import { describe, expect, it, vi } from "vitest";
import { OAuthError } from "@/lib/youtube/oauth";
import type { PostTarget } from "./adapters";
import { CommentEditedError, PostingError } from "./outcome";
import { createYouTubeAdapter } from "./youtube";

const CONN = { clientId: "c", clientSecret: "s", refreshToken: "1//r", channelId: "UC_owner" };
const TARGET: PostTarget = {
  replyId: "r1",
  postId: "p1",
  postExternalId: "dQw4w9WgXcQ",
  postChannelId: "UC_owner",
  commentId: "c1",
  commentExternalId: "UgzABC",
  commentText: "Where can I try it?",
  text: "Thanks! http://localhost:3000/r/AbCd1234 - Brewline team",
};
const tokens = { get: async () => "access-1" };
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
const googleError = (status: number, reason: string, message = "nope") => json(status, { error: { code: status, message, errors: [{ reason }] } });

// The comment as YouTube has it now: the check before posting reads this.
const unchanged = () => json(200, { items: [{ id: "UgzABC", snippet: { textOriginal: TARGET.commentText } }] });

// res answers the insert (POST); check answers the comment lookup (GET) first.
const adapterWith = (res: Response | (() => Promise<Response>), check: () => Promise<Response> | Response = unchanged) => {
  const fetchImpl = vi.fn<typeof fetch>(async (_url, init) =>
    init?.method === "POST" ? (typeof res === "function" ? res() : res) : check(),
  );
  return { fetchImpl, adapter: createYouTubeAdapter(CONN, fetchImpl, tokens) };
};

describe("YouTube adapter", () => {
  it("posts with comments.insert: parentId, textOriginal, bearer token", async () => {
    const { fetchImpl, adapter } = adapterWith(json(200, { id: "UgzABC.reply1", snippet: {} }));
    const posted = await adapter.postReply(TARGET);

    // First the check (GET the comment), then the insert.
    expect(String(fetchImpl.mock.calls[0][0])).toContain("comments?part=snippet&id=UgzABC");
    const [url, init] = fetchImpl.mock.calls[1];
    expect(url).toBe("https://www.googleapis.com/youtube/v3/comments?part=snippet");
    expect(init!.method).toBe("POST");
    expect((init!.headers as Record<string, string>).Authorization).toBe("Bearer access-1");
    expect(JSON.parse(String(init!.body))).toEqual({ snippet: { parentId: "UgzABC", textOriginal: TARGET.text } });
    expect(posted).toEqual({ platformReplyId: "UgzABC.reply1", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&lc=UgzABC.reply1" });
  });

  it("posts only on the connected channel's own videos", () => {
    const { adapter } = adapterWith(json(200, {}));
    expect(adapter.cannotPost!(TARGET)).toBeNull();
    expect(adapter.cannotPost!({ ...TARGET, postChannelId: "UC_hoffmann" })).toBe("This video isn't on your connected channel.");
    // Imported before Day 6: no channel saved, so never posted.
    expect(adapter.cannotPost!({ ...TARGET, postChannelId: null })).toBe("This video isn't on your connected channel.");
  });

  it.each([
    ["quota", googleError(403, "quotaExceeded"), "quota"],
    ["rate limit", googleError(429, "rateLimitExceeded"), "rate_limited"],
    ["token rejected", googleError(401, "authError"), "auth"],
    ["comment deleted", googleError(404, "commentNotFound"), "gone"],
    ["comments off", googleError(403, "commentsDisabled"), "gone"],
    ["other refusal", googleError(400, "processingFailure", "The comment is too long."), "rejected"],
  ])("maps %s to %s", async (_name, res, kind) => {
    const { adapter } = adapterWith(res);
    const err = await adapter.postReply(TARGET).catch((e) => e);
    expect(err).toBeInstanceOf(PostingError);
    expect(err.kind).toBe(kind);
  });

  it("uses retry-after on a rate limit", async () => {
    const { adapter } = adapterWith(googleError(429, "rateLimitExceeded", "slow"));
    const before = Date.now();
    const res = googleError(429, "rateLimitExceeded");
    const { adapter: withHeader } = adapterWith(new Response(res.body, { status: 429, headers: { "retry-after": "30" } }));
    const err = await withHeader.postReply(TARGET).catch((e) => e);
    expect(err.retryAt.getTime()).toBeGreaterThanOrEqual(before + 30_000);
    expect((await adapter.postReply(TARGET).catch((e) => e)).retryAt).toBeNull();
  });

  it("leaves 5xx and network errors ambiguous (a plain Error, never retried by itself)", async () => {
    const { adapter } = adapterWith(googleError(503, "backendError"));
    const err = await adapter.postReply(TARGET).catch((e) => e);
    expect(err).not.toBeInstanceOf(PostingError);

    const { adapter: offline } = adapterWith(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await offline.postReply(TARGET).catch((e) => e)).not.toBeInstanceOf(PostingError);
  });

  it("does not post under a deleted comment", async () => {
    const { fetchImpl, adapter } = adapterWith(json(200, { id: "x" }), () => json(200, { items: [] }));
    expect(await adapter.postReply(TARGET).catch((e) => e)).toMatchObject({ kind: "gone" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("does not post when the comment was edited, and hands back the new text", async () => {
    const edited = () => json(200, { items: [{ id: "UgzABC", snippet: { textOriginal: "This is a scam" } }] });
    const { fetchImpl, adapter } = adapterWith(json(200, { id: "x" }), edited);
    const err = await adapter.postReply(TARGET).catch((e) => e);
    expect(err).toBeInstanceOf(CommentEditedError);
    expect(err.newText).toBe("This is a scam");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("ignores spacing changes, and posts when YouTube gives no raw text", async () => {
    const spaced = () => json(200, { items: [{ id: "UgzABC", snippet: { textOriginal: "  Where can I  try it? " } }] });
    expect(await adapterWith(json(200, { id: "a" }), spaced).adapter.postReply(TARGET)).toMatchObject({ platformReplyId: "a" });
    const noRaw = () => json(200, { items: [{ id: "UgzABC", snippet: { textDisplay: "Where can I try it?" } }] });
    expect(await adapterWith(json(200, { id: "b" }), noRaw).adapter.postReply(TARGET)).toMatchObject({ platformReplyId: "b" });
  });

  it("treats a failed check as not sent: nothing was posted", async () => {
    const { adapter } = adapterWith(json(200, { id: "x" }), async () => {
      throw new TypeError("fetch failed");
    });
    expect(await adapter.postReply(TARGET).catch((e) => e)).toMatchObject({ kind: "not_sent" });
  });

  it("maps token failures: expired login is auth, anything else was never sent", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const expired = createYouTubeAdapter(CONN, fetchImpl, { get: async () => Promise.reject(new OAuthError("invalid_grant", "invalid_grant", 400)) });
    expect(await expired.postReply(TARGET).catch((e) => e)).toMatchObject({ kind: "auth" });
    const down = createYouTubeAdapter(CONN, fetchImpl, { get: async () => Promise.reject(new OAuthError("network", "Could not reach Google")) });
    expect(await down.postReply(TARGET).catch((e) => e)).toMatchObject({ kind: "not_sent" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
