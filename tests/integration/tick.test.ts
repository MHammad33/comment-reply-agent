import { describe, expect, it, vi } from "vitest";
import { runTick, watchedVideoIds, IMPORT_EVERY_MS } from "@/lib/jobs/tick";
import { approveReply } from "@/lib/drafts";
import { YouTubeError, type YouTubeClient } from "@/lib/youtube/client";
import { thread } from "@/lib/youtube/fixtures";
import type { PostingAdapter } from "@/lib/posting/adapters";
import { Comment, Post, Reply } from "@/models";
import { draftedComment, seedBrandAndPost, setupTestDb } from "./db";

setupTestDb();

const VIDEO = { id: "dQw4w9WgXcQ", title: "V60 in 3 minutes", channelId: "UC_owner", channelTitle: "Brewline" };

function youtube(items = [thread("c1", "Where can I buy the kettle?"), thread("c2", "Sour cup")], log: string[] = []) {
  return {
    getVideo: vi.fn(async () => {
      log.push("import");
      return VIDEO;
    }),
    listCommentThreads: vi.fn(async () => ({ items })),
  } satisfies YouTubeClient;
}

describe("runTick", () => {
  it("imports, then posts, then drafts, and nothing needs a click", async () => {
    const { post } = await seedBrandAndPost();
    const { replyId } = await draftedComment(post._id);
    await approveReply(replyId);
    const log: string[] = [];
    const fake: PostingAdapter = {
      name: "the sandbox",
      async postReply(t) {
        log.push("post");
        return { platformReplyId: `s-${t.replyId}`, url: null };
      },
    };

    const r = await runTick({ watchVideoIds: [VIDEO.id], youtube: youtube(undefined, log), adapters: { fake } });

    expect(log).toEqual(["import", "post"]);
    expect(r.imported).toEqual([{ videoId: VIDEO.id, inserted: 2 }]);
    expect(r.posted).toMatchObject({ posted: 1 });
    // The two imported comments were drafted in the same tick.
    expect(r.drafted).toMatchObject({ drafted: 2, failed: 0 });
    expect(r.errors).toEqual([]);
    expect(await Comment.countDocuments({ platform: "youtube", status: "drafted" })).toBe(2);
    expect((await Post.findOne({ externalId: VIDEO.id }).lean())!.channelId).toBe("UC_owner");
  });

  it("imports a watched video at most every 5 minutes", async () => {
    await seedBrandAndPost();
    const t0 = new Date("2026-12-06T10:00:00Z");
    const yt = youtube();
    const tick = (at: Date) => runTick({ now: () => at, watchVideoIds: [VIDEO.id], youtube: yt });

    await tick(t0);
    expect((await tick(new Date(t0.getTime() + 60_000))).importSkipped).toBe(1);
    expect((await tick(new Date(t0.getTime() + IMPORT_EVERY_MS - 1))).importSkipped).toBe(1);
    expect((await tick(new Date(t0.getTime() + IMPORT_EVERY_MS))).imported).toHaveLength(1);
    expect(yt.getVideo).toHaveBeenCalledTimes(2);
  });

  it("an import failure is reported, waits 5 minutes, and never stops posting or drafting", async () => {
    const { post } = await seedBrandAndPost();
    await Post.create({ brandId: post.brandId, platform: "youtube", externalId: VIDEO.id, title: "V60", url: "https://youtu.be/x", channelId: "UC_owner" });
    const { replyId } = await draftedComment(post._id);
    await approveReply(replyId);
    await Comment.create({ postId: post._id, platform: "fake", externalId: "n1", authorName: "a", text: "Ship to Canada?", publishedAt: new Date() });

    const broken = {
      getVideo: vi.fn(async () => {
        throw new YouTubeError("quotaExceeded", "The YouTube API daily quota is used up. It resets at midnight Pacific time.", 403);
      }),
      listCommentThreads: vi.fn(),
    } satisfies YouTubeClient;
    const now = new Date();
    const r = await runTick({ now: () => now, watchVideoIds: [VIDEO.id], youtube: broken });

    expect(r.errors).toEqual([`import ${VIDEO.id}: The YouTube API daily quota is used up. It resets at midnight Pacific time.`]);
    expect(r.posted).toMatchObject({ posted: 1 });
    expect(r.drafted).toMatchObject({ drafted: 1 });
    expect((await Reply.findById(replyId).lean())!.post!.state).toBe("posted");
    // Stamped, so the next minute's tick does not spend quota again.
    expect((await Post.findOne({ externalId: VIDEO.id }).lean())!.lastImportedAt).toEqual(now);
    expect((await runTick({ now: () => new Date(now.getTime() + 60_000), watchVideoIds: [VIDEO.id], youtube: broken })).importSkipped).toBe(1);
  });

  it("says so when videos are watched but there is no API key", async () => {
    await seedBrandAndPost();
    const r = await runTick({ watchVideoIds: [VIDEO.id], youtube: null });
    expect(r.errors).toEqual(["import: YOUTUBE_API_KEY is not set"]);
    expect(r.drafted).not.toBeNull();
  });
});

describe("watchedVideoIds", () => {
  it("reads ids and URLs, drops junk and duplicates", () => {
    expect(
      watchedVideoIds({ YOUTUBE_WATCH_VIDEO_IDS: " dQw4w9WgXcQ, https://youtu.be/dQw4w9WgXcQ ,https://www.youtube.com/watch?v=AbCdEfGhIjK, nope, " }),
    ).toEqual(["dQw4w9WgXcQ", "AbCdEfGhIjK"]);
    expect(watchedVideoIds({})).toEqual([]);
  });
});
