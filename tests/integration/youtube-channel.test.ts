import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChannelConnection, Comment, Post } from "@/models";
import { importChannelComments } from "@/lib/youtube/import";
import { syncConnectedChannel } from "@/lib/youtube/channelSync";
import { disconnectYouTube, getYouTubeConnection, saveYouTubeConnection, youTubeStatus } from "@/lib/youtube/connection";
import { runTick } from "@/lib/jobs/tick";
import { YouTubeError, type YouTubeChannelClient, type YouTubeThread } from "@/lib/youtube/client";
import { thread } from "@/lib/youtube/fixtures";
import { seedBrandAndPost, setupTestDb } from "./db";

setupTestDb();

const CHANNEL = "UC_owner";
const onVideo = (t: YouTubeThread, videoId: string): YouTubeThread => ({ ...t, snippet: { ...t.snippet, videoId } });

function channelClient(pages: YouTubeThread[][]) {
  let call = 0;
  return {
    getVideos: vi.fn(async (ids: string[]) => ids.map((id) => ({ id, title: `Video ${id}`, channelId: CHANNEL, channelTitle: "Owner" }))),
    // Every comment still there, text unknown: no edits or deletions by default.
    getComments: vi.fn(async (ids: string[]) => ids.map((id) => ({ id, text: null as string | null }))),
    listChannelCommentThreads: vi.fn(async () => {
      const items = pages[Math.min(call, pages.length - 1)];
      call += 1;
      return { items, nextPageToken: call < pages.length ? `p${call}` : undefined };
    }),
  } satisfies YouTubeChannelClient;
}

describe("whole-channel import", () => {
  it("brings in comments from every video, one post per video", async () => {
    await seedBrandAndPost();
    const client = channelClient([
      [onVideo(thread("c1", "Where can I try it?"), "aaaaaaaaaaa"), onVideo(thread("c2", "Nice"), "bbbbbbbbbbb")],
      [onVideo(thread("c3", "Does it work on Instagram?"), "aaaaaaaaaaa"), onVideo(thread("c4", "mine", { channel: CHANNEL }), "aaaaaaaaaaa")],
    ]);

    const r = await importChannelComments(client, CHANNEL);
    expect(r).toMatchObject({ fetched: 4, inserted: 3, videos: 2, pages: 2, skipped: { own_channel: 1 } });
    // One videos call per page with unknown videos: page 2 only had a known one.
    expect(client.getVideos).toHaveBeenCalledTimes(1);

    const posts = await Post.find({ platform: "youtube" }).sort({ externalId: 1 }).lean();
    expect(posts.map((p) => [p.externalId, p.title, p.channelId])).toEqual([
      ["aaaaaaaaaaa", "Video aaaaaaaaaaa", CHANNEL],
      ["bbbbbbbbbbb", "Video bbbbbbbbbbb", CHANNEL],
    ]);
    expect(await Comment.countDocuments({ platform: "youtube", status: "new" })).toBe(3);
  });

  it("stops at the first page with nothing new", async () => {
    await seedBrandAndPost();
    const pages = [[onVideo(thread("c1", "first"), "aaaaaaaaaaa")], [onVideo(thread("c0", "older"), "aaaaaaaaaaa")]];
    await importChannelComments(channelClient(pages), CHANNEL);
    const again = channelClient(pages);
    const r = await importChannelComments(again, CHANNEL);
    expect(r).toMatchObject({ inserted: 0, stoppedEarly: true, pages: 1 });
    expect(again.getVideos).not.toHaveBeenCalled();
  });
});

describe("connected channel", () => {
  const KEYS = ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "YOUTUBE_REFRESH_TOKEN", "YOUTUBE_CHANNEL_ID"];
  beforeEach(() => {
    process.env.GOOGLE_OAUTH_CLIENT_ID = "client-id";
    process.env.GOOGLE_OAUTH_CLIENT_SECRET = "client-secret";
  });
  afterEach(() => {
    for (const k of KEYS) delete process.env[k];
  });

  it("stores the login encrypted and reads it back for posting", async () => {
    await saveYouTubeConnection({ channelId: CHANNEL, channelTitle: "Owner", refreshToken: "1//refresh-token" });
    const doc = await ChannelConnection.findById("youtube").lean();
    expect(doc!.refreshTokenEnc).not.toContain("refresh-token");

    expect(await getYouTubeConnection()).toMatchObject({ channelId: CHANNEL, refreshToken: "1//refresh-token", source: "settings" });
    const status = await youTubeStatus();
    expect(status.connected).toMatchObject({ source: "settings", channelTitle: "Owner" });
    expect(JSON.stringify(status)).not.toContain("refresh-token");
  });

  it("falls back to the env login, and forgets the saved one on disconnect", async () => {
    process.env.YOUTUBE_REFRESH_TOKEN = "env-token";
    process.env.YOUTUBE_CHANNEL_ID = "UC_env";
    expect(await getYouTubeConnection()).toMatchObject({ channelId: "UC_env", source: "env" });

    await saveYouTubeConnection({ channelId: CHANNEL, channelTitle: "Owner", refreshToken: "saved" });
    const revoke = vi.fn(async () => new Response(null, { status: 200 }));
    await disconnectYouTube(revoke);
    expect(revoke).toHaveBeenCalledTimes(1);
    expect(String((revoke.mock.calls[0] as unknown as [string, RequestInit])[1].body)).toBe("token=saved");
    expect(await ChannelConnection.countDocuments()).toBe(0);
    expect(await getYouTubeConnection()).toMatchObject({ source: "env" });
  });

  it("imports when due, and records a failure instead of throwing", async () => {
    await seedBrandAndPost();
    await saveYouTubeConnection({ channelId: CHANNEL, channelTitle: "Owner", refreshToken: "t" });
    const now = new Date("2026-12-07T12:00:00Z");
    const client = channelClient([[onVideo(thread("c1", "hello"), "aaaaaaaaaaa")]]);

    expect(await syncConnectedChannel({ now, everyMs: 300_000, client })).toMatchObject({ ran: true, inserted: 1, error: null });
    const soon = new Date(now.getTime() + 60_000);
    expect(await syncConnectedChannel({ now: soon, everyMs: 300_000, client })).toEqual({ ran: false, reason: "not_due" });

    const broken = channelClient([]);
    broken.listChannelCommentThreads.mockRejectedValue(new YouTubeError("quotaExceeded", "The YouTube API daily quota is used up.", 403));
    const r = await syncConnectedChannel({ now: soon, everyMs: 300_000, force: true, client: broken });
    expect(r).toMatchObject({ ran: true, error: expect.stringMatching(/quota/) });
    expect((await youTubeStatus()).connected).toMatchObject({ lastImportError: expect.stringMatching(/quota/) });
  });

  it("imports once when several inboxes and the job ask at the same time", async () => {
    await seedBrandAndPost();
    await saveYouTubeConnection({ channelId: CHANNEL, channelTitle: "Owner", refreshToken: "t" });
    const client = channelClient([[onVideo(thread("c1", "hello"), "aaaaaaaaaaa")]]);
    const now = new Date();
    const runs = await Promise.all([1, 2, 3, 4].map(() => syncConnectedChannel({ now, everyMs: 60_000, client })));
    expect(runs.filter((r) => r.ran)).toHaveLength(1);
    expect(client.listChannelCommentThreads).toHaveBeenCalledTimes(1);
  });

  it("runs in the background job", async () => {
    await seedBrandAndPost();
    await saveYouTubeConnection({ channelId: CHANNEL, channelTitle: "Owner", refreshToken: "t" });
    const client = channelClient([[onVideo(thread("c1", "hello"), "aaaaaaaaaaa")]]);
    const r = await runTick({ watchVideoIds: [], channelYoutube: client, adapters: {} });
    expect(r.imported).toEqual([{ videoId: `channel:${CHANNEL}`, inserted: 1 }]);
  });

  it("does nothing when no channel is connected", async () => {
    expect(await syncConnectedChannel({ now: new Date(), everyMs: 0 })).toEqual({ ran: false, reason: "not_connected" });
  });
});
