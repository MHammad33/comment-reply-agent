import { describe, expect, it, vi } from "vitest";
import { approveReply, editReply, rejectReply } from "@/lib/drafts";
import { listComments } from "@/lib/comments";
import { postPending, retryPosting, POST_LEASE_MS } from "@/lib/posting/queue";
import { PostingError } from "@/lib/posting/outcome";
import { sandboxAdapter, type PostingAdapter, type PostTarget } from "@/lib/posting/adapters";
import { Brand, Comment, Post, Reply } from "@/models";
import { OAuthError } from "@/lib/youtube/oauth";
import { createYouTubeAdapter } from "@/lib/posting/youtube";
import { draftedComment, seedBrandAndPost, setupTestDb } from "./db";

setupTestDb();

const replyPost = async (id: string) => (await Reply.findById(id).lean())!.post;

// Records every call. fail: what to throw on each call, in order (undefined = succeed).
function recorder(fail: unknown[] = []): PostingAdapter & { calls: PostTarget[] } {
  const calls: PostTarget[] = [];
  return {
    name: "TestTube",
    calls,
    async postReply(target) {
      calls.push(target);
      const err = fail[calls.length - 1];
      if (err) throw err;
      await new Promise((r) => setTimeout(r, 20));
      return { platformReplyId: `tt-${calls.length}`, url: `https://tt.example/${calls.length}` };
    },
  };
}

describe("posting approved replies (sandbox)", () => {
  it("approve queues the reply, and the queue posts the final text once", async () => {
    const { post } = await seedBrandAndPost();
    const { replyId, commentId } = await draftedComment(post._id);
    const fake = recorder();

    const approved = await approveReply(replyId);
    expect(await replyPost(replyId)).toMatchObject({ state: "pending", attempts: 0 });

    const run = await postPending({ adapters: { fake } });
    expect(run).toEqual({ posted: 1, failed: 0, notPostable: 0, waiting: 0 });
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]).toMatchObject({ replyId, text: approved.finalText });
    expect(fake.calls[0].text).toMatch(/\/r\/[A-Za-z0-9]{8}/);
    expect(await replyPost(replyId)).toMatchObject({ state: "posted", attempts: 1, platformReplyId: "tt-1", url: "https://tt.example/1", error: null });

    // Nothing left to do.
    expect(await postPending({ adapters: { fake } })).toMatchObject({ posted: 0 });
    expect(fake.calls).toHaveLength(1);
    // The comment stays approved, and the inbox shows the state.
    const item = (await listComments()).find((c) => c.id === commentId)!;
    expect(item.status).toBe("approved");
    expect(item.reply!.post).toMatchObject({ state: "posted", url: "https://tt.example/1" });
  });

  it("the real sandbox adapter posts with no external call", async () => {
    const { post } = await seedBrandAndPost();
    const { replyId } = await draftedComment(post._id);
    await editReply(replyId, "Thanks! {{link}}");
    await postPending();
    expect(await replyPost(replyId)).toMatchObject({ state: "posted", platformReplyId: `sandbox-${replyId}` });
    expect(sandboxAdapter.name).toBe("the sandbox");
  });

  it("parallel workers post each reply exactly once", async () => {
    const { post } = await seedBrandAndPost();
    const ids = [];
    for (let i = 0; i < 4; i++) {
      const { replyId } = await draftedComment(post._id);
      await approveReply(replyId);
      ids.push(replyId);
    }
    const fake = recorder();
    const runs = await Promise.all([1, 2, 3].map(() => postPending({ adapters: { fake } })));

    expect(runs.reduce((n, r) => n + r.posted, 0)).toBe(4);
    expect(fake.calls.map((c) => c.replyId).sort()).toEqual([...ids].sort());
  });

  it("rejected and draft replies are never posted", async () => {
    const { post } = await seedBrandAndPost();
    const a = await draftedComment(post._id);
    await draftedComment(post._id);
    await rejectReply(a.replyId);
    const fake = recorder();
    expect(await postPending({ adapters: { fake } })).toMatchObject({ posted: 0 });
    expect(fake.calls).toHaveLength(0);
    expect(await replyPost(a.replyId)).toBeNull();
  });

  it("touches the comment so open inboxes refresh", async () => {
    const { post } = await seedBrandAndPost();
    const { replyId, commentId } = await draftedComment(post._id);
    await approveReply(replyId);
    const later = new Date(Date.now() + 60_000);
    await postPending({ now: () => later });
    expect((await Comment.findById(commentId).lean())!.updatedAt).toEqual(later);
  });
});

describe("posting failures", () => {
  it("quota waits and retries by itself later", async () => {
    const { post } = await seedBrandAndPost();
    const { replyId } = await draftedComment(post._id);
    await approveReply(replyId);
    const resetAt = new Date(Date.now() + 3600_000);
    const fake = recorder([new PostingError("quota", "quotaExceeded", resetAt)]);

    expect(await postPending({ adapters: { fake } })).toMatchObject({ waiting: 1 });
    expect(await replyPost(replyId)).toMatchObject({ state: "pending", nextAt: resetAt, error: expect.stringMatching(/quota/) });

    // Not due yet.
    await postPending({ adapters: { fake } });
    expect(fake.calls).toHaveLength(1);

    await postPending({ adapters: { fake }, now: () => new Date(resetAt.getTime() + 1000) });
    expect(fake.calls).toHaveLength(2);
    expect(await replyPost(replyId)).toMatchObject({ state: "posted", attempts: 2, error: null });
  });

  it("an ambiguous failure stops; Retry posting posts it", async () => {
    const { post } = await seedBrandAndPost();
    const { replyId } = await draftedComment(post._id);
    await approveReply(replyId);
    const fake = recorder([new Error("socket hang up")]);

    expect(await postPending({ adapters: { fake } })).toMatchObject({ failed: 1 });
    expect(await replyPost(replyId)).toMatchObject({
      state: "failed",
      error: "Not sure it was posted. Check TestTube, then Retry posting.",
    });
    // Never retried by itself.
    await postPending({ adapters: { fake }, now: () => new Date(Date.now() + 86_400_000) });
    expect(fake.calls).toHaveLength(1);

    await retryPosting(replyId);
    await postPending({ adapters: { fake } });
    expect(fake.calls).toHaveLength(2);
    expect(await replyPost(replyId)).toMatchObject({ state: "posted", attempts: 2 });
  });

  it("a worker that died mid-post leaves it failed, not reposted", async () => {
    const { post } = await seedBrandAndPost();
    const { replyId } = await draftedComment(post._id);
    await approveReply(replyId);
    await Reply.updateOne({ _id: replyId }, { $set: { "post.state": "posting", "post.leaseUntil": new Date(Date.now() + POST_LEASE_MS) } });

    const fake = recorder();
    expect(await postPending({ adapters: { fake } })).toMatchObject({ failed: 0, posted: 0 });
    expect(await postPending({ adapters: { fake }, now: () => new Date(Date.now() + POST_LEASE_MS + 1000) })).toMatchObject({ failed: 1 });
    expect(fake.calls).toHaveLength(0);
    expect(await replyPost(replyId)).toMatchObject({ state: "failed", error: expect.stringMatching(/Not sure it was posted/) });
  });

  it("a YouTube reply with no YouTube adapter is not postable, and says why", async () => {
    const { post } = await seedBrandAndPost();
    const { replyId, comment } = await draftedComment(post._id);
    await Comment.updateOne({ _id: comment._id }, { platform: "youtube" });
    await approveReply(replyId);

    expect(await postPending()).toMatchObject({ notPostable: 1 });
    expect(await replyPost(replyId)).toMatchObject({ state: "not_postable", error: "YouTube isn't connected. Connect it in Settings, then Try again." });
  });

  it("Retry posting is refused unless the reply failed", async () => {
    const { post } = await seedBrandAndPost();
    const { replyId } = await draftedComment(post._id);
    await expect(retryPosting(replyId)).rejects.toMatchObject({ status: 409 });
    await approveReply(replyId);
    await expect(retryPosting(replyId)).rejects.toMatchObject({ status: 409 });
    await postPending();
    await expect(retryPosting(replyId)).rejects.toMatchObject({ status: 409, message: "Already posted." });
    await expect(retryPosting("nope")).rejects.toMatchObject({ status: 404 });
  });
});

describe("posting to YouTube (stubbed Google)", () => {
  const CONN = { clientId: "c", clientSecret: "s", refreshToken: "1//r", channelId: "UC_owner" };

  async function youtubeReply(channelId: string | null) {
    const { post, brand } = await seedBrandAndPost();
    const video = await Post.create({
      brandId: brand._id, platform: "youtube", externalId: "dQw4w9WgXcQ", title: "V60", url: "https://youtu.be/x", channelId,
    });
    const { replyId, comment } = await draftedComment(post._id);
    await Comment.updateOne({ _id: comment._id }, { platform: "youtube", postId: video._id, externalId: "UgzABC" });
    await approveReply(replyId);
    return replyId;
  }

  // GET is the check before posting (the comment, unchanged); POST is the insert.
  const google = () =>
    vi.fn<typeof fetch>(async (_url, init) =>
      init?.method === "POST"
        ? new Response(JSON.stringify({ id: "UgzABC.r1" }), { status: 200 })
        : new Response(JSON.stringify({ items: [{ id: "UgzABC", snippet: { textOriginal: "Where can I buy this?" } }] }), { status: 200 }),
    );

  it("posts on the connected channel's own video, and links to the reply", async () => {
    const replyId = await youtubeReply("UC_owner");
    const fetchImpl = google();
    const youtube = createYouTubeAdapter(CONN, fetchImpl, { get: async () => "tok" });

    expect(await postPending({ adapters: { youtube } })).toMatchObject({ posted: 1 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchImpl.mock.calls[1][1]!.body)).snippet.parentId).toBe("UgzABC");
    expect(await replyPost(replyId)).toMatchObject({
      state: "posted",
      platformReplyId: "UgzABC.r1",
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&lc=UgzABC.r1",
    });
  });

  it("never calls YouTube for another channel's video, or one imported before channels were saved", async () => {
    for (const channelId of ["UC_hoffmann", null]) {
      const replyId = await youtubeReply(channelId);
      const fetchImpl = google();
      const youtube = createYouTubeAdapter(CONN, fetchImpl, { get: async () => "tok" });

      expect(await postPending({ adapters: { youtube } })).toMatchObject({ notPostable: 1, posted: 0 });
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(await replyPost(replyId)).toMatchObject({ state: "not_postable", error: "This video isn't on your connected channel." });
      await Promise.all([Comment.deleteMany({}), Reply.deleteMany({}), Post.deleteMany({}), Brand.deleteMany({})]);
    }
  });

  it("an expired login stops with the reconnect message", async () => {
    const replyId = await youtubeReply("UC_owner");
    const youtube = createYouTubeAdapter(CONN, google(), { get: () => Promise.reject(new OAuthError("invalid_grant", "invalid_grant")) });
    await postPending({ adapters: { youtube } });
    expect(await replyPost(replyId)).toMatchObject({
      state: "failed",
      error: "YouTube login expired. Reconnect it in Settings, then Retry posting.",
    });
  });
});
