import { describe, expect, it, vi } from "vitest";
import { importVideoComments } from "@/lib/youtube/import";
import { YouTubeError, type YouTubeClient, type YouTubeThread } from "@/lib/youtube/client";
import { thread } from "@/lib/youtube/fixtures";
import { Comment, Post } from "@/models";
import { seedBrandAndPost, setupTestDb } from "./db";

setupTestDb();

const VIDEO = { id: "dQw4w9WgXcQ", title: "V60 in 3 minutes", channelId: "UC_owner", channelTitle: "Brewline" };

// Pages served newest first, like order=time. Respects maxResults.
function stubClient(pages: YouTubeThread[][]) {
  const stub = {
    calls: 0,
    getVideo: vi.fn(async () => VIDEO),
    listCommentThreads: vi.fn(async (_id: string, { pageToken, maxResults }: { pageToken?: string; maxResults: number }) => {
      stub.calls += 1;
      const i = pageToken ? Number(pageToken) : 0;
      return {
        items: pages[i].slice(0, maxResults),
        nextPageToken: i + 1 < pages.length ? String(i + 1) : undefined,
      };
    }),
  };
  return stub satisfies YouTubeClient;
}

const page1 = [thread("c5", "Where can I buy the kettle?"), thread("c4", "Thanks all!", { channel: "UC_owner" }), thread("c3", "Sour cup")];
const page2 = [thread("c2", "What ratio for Chemex?"), thread("c1", "   ")];

describe("importVideoComments", () => {
  it("creates the post and inserts top-level comments, skipping own-channel and empty ones", async () => {
    await seedBrandAndPost();
    const r = await importVideoComments(stubClient([page1, page2]), VIDEO.id);

    expect(r).toMatchObject({
      inserted: 3, existing: 0, fetched: 5, pages: 2, quotaUnits: 3, stoppedEarly: false,
      skipped: { own_channel: 1, empty: 1, too_long: 0 },
    });
    const post = await Post.findOne({ platform: "youtube", externalId: VIDEO.id }).lean();
    expect(post).toMatchObject({ title: VIDEO.title, url: `https://www.youtube.com/watch?v=${VIDEO.id}`, channelId: "UC_owner" });

    const comments = await Comment.find({ platform: "youtube" }).lean();
    expect(comments.map((c) => c.externalId).sort()).toEqual(["c2", "c3", "c5"]);
    for (const c of comments) {
      expect(c).toMatchObject({ status: "new", label: null, attempts: 0 });
      expect(String(c.postId)).toBe(String(post!._id));
      expect(c.updatedAt).toBeInstanceOf(Date); // the live feed polls on this
    }
  });

  it("re-import inserts nothing, stops after the first page and costs 2 units", async () => {
    await seedBrandAndPost();
    await importVideoComments(stubClient([page1, page2]), VIDEO.id);
    const again = stubClient([page1, page2]);
    const r = await importVideoComments(again, VIDEO.id);
    expect(r).toMatchObject({ inserted: 0, existing: 2, pages: 1, quotaUnits: 2, stoppedEarly: true });
    expect(again.calls).toBe(1);
    expect(await Comment.countDocuments({ platform: "youtube" })).toBe(3);
    expect(await Post.countDocuments({ platform: "youtube" })).toBe(1);
  });

  it("never changes a comment that is already stored", async () => {
    await seedBrandAndPost();
    await importVideoComments(stubClient([page1, page2]), VIDEO.id);
    await Comment.updateOne({ externalId: "c5" }, { status: "approved", label: "wants_to_buy" });

    const edited = [thread("c5", "EDITED on YouTube"), ...page1.slice(1)];
    await importVideoComments(stubClient([edited, page2]), VIDEO.id);
    expect(await Comment.findOne({ externalId: "c5" }).lean()).toMatchObject({
      text: "Where can I buy the kettle?",
      status: "approved",
      label: "wants_to_buy",
    });
  });

  it("leaves updatedAt alone on stored comments, so a re-import sends no feed changes", async () => {
    await seedBrandAndPost();
    await importVideoComments(stubClient([page1, page2]), VIDEO.id);
    // An old stamp, written past Mongoose so it is not replaced with "now".
    const old = new Date("2026-01-01T00:00:00Z");
    await Comment.collection.updateMany({ platform: "youtube" }, { $set: { updatedAt: old } });

    const newer = [thread("c6", "Is the grinder back in stock?"), ...page1];
    await importVideoComments(stubClient([newer, page2]), VIDEO.id);

    const stamps = Object.fromEntries(
      (await Comment.find({ platform: "youtube" }).lean()).map((c) => [c.externalId, c.updatedAt.getTime()]),
    );
    expect(stamps).toMatchObject({ c2: old.getTime(), c3: old.getTime(), c5: old.getTime() });
    expect(stamps.c6).toBeGreaterThan(old.getTime()); // a new comment still reaches the feed
  });

  it("picks up new comments on top and stops at the first fully known page", async () => {
    await seedBrandAndPost();
    await importVideoComments(stubClient([page1, page2]), VIDEO.id);
    const newer = [thread("c6", "Is the grinder back in stock?"), ...page1];
    const r = await importVideoComments(stubClient([newer, page2]), VIDEO.id);
    expect(r).toMatchObject({ inserted: 1, pages: 2, stoppedEarly: true });
  });

  it("respects max", async () => {
    await seedBrandAndPost();
    const r = await importVideoComments(stubClient([page1, page2]), VIDEO.id, { max: 2 });
    expect(r.fetched).toBe(2);
    expect(r.pages).toBe(1);
  });

  it("passes YouTube errors through and writes no comments", async () => {
    await seedBrandAndPost();
    const client = stubClient([page1]);
    client.listCommentThreads.mockRejectedValueOnce(new YouTubeError("commentsDisabled", "This video has comments turned off.", 403));
    await expect(importVideoComments(client, VIDEO.id)).rejects.toMatchObject({ reason: "commentsDisabled" });
    expect(await Comment.countDocuments({ platform: "youtube" })).toBe(0);
  });

  it("fails clearly when there is no brand", async () => {
    await expect(importVideoComments(stubClient([page1]), VIDEO.id)).rejects.toMatchObject({ status: 404 });
  });
});
