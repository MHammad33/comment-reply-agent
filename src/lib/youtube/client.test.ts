import { describe, expect, it, vi } from "vitest";
import { YouTubeError, createYouTubeClient } from "./client";
import { thread } from "./fixtures";

const KEY = "AIza-test-key-123";
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const googleError = (code: number, reason: string, message = "x") => ({
  error: { code, message, errors: [{ reason, message }] },
});

describe("YouTube client", () => {
  it("sends the key in a header, never in the URL", async () => {
    const fetchStub = vi.fn(async () => json(200, { items: [] }));
    await createYouTubeClient(KEY, fetchStub).listCommentThreads("dQw4w9WgXcQ", { maxResults: 100 });
    const [url, init] = fetchStub.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).not.toContain(KEY);
    expect(url).toContain("order=time");
    expect(url).toContain("textFormat=plainText");
    expect((init.headers as Record<string, string>)["X-Goog-Api-Key"]).toBe(KEY);
  });

  it("returns video details", async () => {
    const client = createYouTubeClient(KEY, async () =>
      json(200, { items: [{ id: "dQw4w9WgXcQ", snippet: { title: "Brew guide", channelId: "UC_owner", channelTitle: "Brewline" } }] }),
    );
    expect(await client.getVideo("dQw4w9WgXcQ")).toEqual({
      id: "dQw4w9WgXcQ",
      title: "Brew guide",
      channelId: "UC_owner",
      channelTitle: "Brewline",
    });
  });

  it("treats an empty video list as not found", async () => {
    const client = createYouTubeClient(KEY, async () => json(200, { items: [] }));
    await expect(client.getVideo("aaaaaaaaaaa")).rejects.toMatchObject({ reason: "videoNotFound" });
  });

  it("parses a page of threads", async () => {
    const client = createYouTubeClient(KEY, async () => json(200, { nextPageToken: "p2", items: [thread("c1", "hi")] }));
    const page = await client.listCommentThreads("dQw4w9WgXcQ", { maxResults: 5 });
    expect(page.nextPageToken).toBe("p2");
    expect(page.items[0].snippet.topLevelComment.snippet.textOriginal).toBe("hi");
  });

  it.each([
    [403, "commentsDisabled", /comments turned off/],
    [403, "quotaExceeded", /quota/],
    [404, "videoNotFound", /not found/],
  ])("maps %i %s to a clear error", async (status, reason, message) => {
    const client = createYouTubeClient(KEY, async () => json(status, googleError(status, reason)));
    const err = await client.listCommentThreads("dQw4w9WgXcQ", { maxResults: 5 }).catch((e) => e);
    expect(err).toBeInstanceOf(YouTubeError);
    expect(err.reason).toBe(reason);
    expect(err.message).toMatch(message);
  });

  it("recognises a bad key (400 badRequest) and never echoes it", async () => {
    const client = createYouTubeClient(KEY, async () =>
      json(400, googleError(400, "badRequest", `API key not valid. Please pass a valid API key. (${KEY})`)),
    );
    const err = await client.getVideo("dQw4w9WgXcQ").catch((e) => e);
    expect(err.reason).toBe("keyInvalid");
    expect(err.message).not.toContain(KEY);
  });

  it("retries once on a 5xx, never on 403", async () => {
    const flaky = vi.fn().mockResolvedValueOnce(json(503, {})).mockResolvedValueOnce(json(200, { items: [] }));
    await createYouTubeClient(KEY, flaky).listCommentThreads("dQw4w9WgXcQ", { maxResults: 5 });
    expect(flaky).toHaveBeenCalledTimes(2);

    const quota = vi.fn(async () => json(403, googleError(403, "quotaExceeded")));
    await createYouTubeClient(KEY, quota).listCommentThreads("dQw4w9WgXcQ", { maxResults: 5 }).catch(() => {});
    expect(quota).toHaveBeenCalledTimes(1);
  });

  it("rejects a response with an unexpected shape", async () => {
    const client = createYouTubeClient(KEY, async () => json(200, { items: [{ id: 1 }] }));
    await expect(client.listCommentThreads("dQw4w9WgXcQ", { maxResults: 5 })).rejects.toThrow();
  });

  it("lists comments across a whole channel", async () => {
    const fetchStub = vi.fn(async () => json(200, { items: [] }));
    await createYouTubeClient(KEY, fetchStub).listChannelCommentThreads("UC_owner", { maxResults: 100 });
    const [url] = fetchStub.mock.calls[0] as unknown as [string];
    expect(url).toContain("allThreadsRelatedToChannelId=UC_owner");
    expect(url).toContain("order=time");
    expect(url).not.toContain("videoId=");
  });

  it("looks up several videos in one call, and none for an empty list", async () => {
    const fetchStub = vi.fn(async () =>
      json(200, { items: [{ id: "aaaaaaaaaaa", snippet: { title: "One", channelId: "UC_owner" } }] }),
    );
    const client = createYouTubeClient(KEY, fetchStub);
    expect(await client.getVideos([])).toEqual([]);
    expect(fetchStub).not.toHaveBeenCalled();

    const videos = await client.getVideos(["aaaaaaaaaaa", "bbbbbbbbbbb", "aaaaaaaaaaa"]);
    expect(videos).toEqual([{ id: "aaaaaaaaaaa", title: "One", channelId: "UC_owner", channelTitle: "" }]);
    const [url] = fetchStub.mock.calls[0] as unknown as [string];
    expect(new URL(url).searchParams.get("id")).toBe("aaaaaaaaaaa,bbbbbbbbbbb");
  });
});
