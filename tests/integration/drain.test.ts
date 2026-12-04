import { afterEach, describe, expect, it, vi } from "vitest";
import type { LlmConfig } from "@/lib/ai/config";
import { drainQueue, type DrainOptions } from "@/lib/drafting/drain";
import { importVideoComments } from "@/lib/youtube/import";
import { thread } from "@/lib/youtube/fixtures";
import type { YouTubeClient } from "@/lib/youtube/client";
import { Comment, Post, Reply } from "@/models";
import { seedBrandAndPost, setupTestDb } from "./db";

setupTestDb();

const FAKE: LlmConfig = { provider: "fake", model: "fake-rules-v1", apiKey: null, keySource: "none" };

afterEach(() => {
  delete process.env.FAKE_LLM_FAIL;
});

// A hand-moved clock whose sleep() moves it forward instead of waiting.
// onSleep runs on every sleep, e.g. to lift a simulated rate limit.
function clock(onSleep: (ms: number, n: number) => void | Promise<void> = () => {}) {
  let t = Date.now() + 1000;
  const sleeps: number[] = [];
  return {
    sleeps,
    now: () => new Date(t),
    sleep: async (ms: number) => {
      sleeps.push(ms);
      t += ms;
      await onSleep(ms, sleeps.length);
    },
  };
}

async function newComments(n: number, from = 0) {
  const post = (await Post.findOne()) ?? (await seedBrandAndPost()).post;
  await Comment.insertMany(
    Array.from({ length: n }, (_, i) => ({
      postId: post._id,
      platform: "fake",
      externalId: `d-${from + i}`,
      authorName: `viewer${from + i}`,
      text: "What grind size for a V60?",
      publishedAt: new Date(),
    })),
  );
}

const drain = (c: ReturnType<typeof clock>, extra: DrainOptions = {}) =>
  drainQueue({ config: FAKE, now: c.now, sleep: c.sleep, ...extra });

describe("drainQueue", () => {
  it("drafts the whole backlog and stops when nothing is due", async () => {
    await newComments(4);
    const c = clock();
    expect(await drain(c)).toEqual({ drafted: 4, failed: 0, stopped: "empty", pausedUntil: null });
    expect(c.sleeps).toEqual([]);
  });

  it("waits out a short rate limit, then drafts everything, including the comment that hit it", async () => {
    await newComments(3);
    process.env.FAKE_LLM_FAIL = "rate_limited:5000";
    const c = clock(() => {
      delete process.env.FAKE_LLM_FAIL; // the limit is over after the wait
    });

    const r = await drain(c);

    expect(r).toMatchObject({ drafted: 3, failed: 1, stopped: "empty" });
    expect(c.sleeps).toEqual([5250]); // the pause plus a small margin
    expect(await Comment.countDocuments({ status: "drafted" })).toBe(3);
  });

  it("stops on a long pause and leaves the rest queued", async () => {
    await newComments(3);
    process.env.FAKE_LLM_FAIL = "rate_limited:600000"; // 10 min, over the 2 min a script waits
    const c = clock();

    const r = await drain(c);

    expect(r).toMatchObject({ drafted: 0, failed: 1, stopped: "long_pause" });
    expect(r.pausedUntil!.getTime()).toBe(c.now().getTime() + 600_000);
    expect(c.sleeps).toEqual([]);
    expect(await Comment.countDocuments({ status: "new", errorKind: null })).toBe(2); // never tried
  });

  it("stops at the first rejected key instead of failing the whole backlog", async () => {
    await newComments(5);
    process.env.FAKE_LLM_FAIL = "bad_key";
    const r = await drain(clock());
    expect(r).toMatchObject({ drafted: 0, failed: 1, stopped: "bad_key" });
    expect(await Comment.countDocuments({ errorKind: null })).toBe(4);
  });

  it("respects maxComments across runs", async () => {
    await newComments(4);
    expect(await drain(clock(), { maxComments: 3 })).toMatchObject({ drafted: 3, stopped: "limit" });
    expect(await Comment.countDocuments({ status: "new" })).toBe(1);
  });

  it("in watch mode, idles and then drafts comments that arrive later", async () => {
    await newComments(1);
    const c = clock(async (_ms, n) => {
      if (n === 1) await newComments(1, 1); // a comment arrives while idle
    });

    const r = await drain(c, { watch: true, maxComments: 2, idleMs: 10_000 });

    expect(r).toMatchObject({ drafted: 2, stopped: "limit" });
    expect(c.sleeps).toEqual([10_000]);
  });

  it("drafts what a YouTube import inserted", async () => {
    await seedBrandAndPost();
    const client = {
      getVideo: vi.fn(async () => ({ id: "dQw4w9WgXcQ", title: "V60", channelId: "UC_owner", channelTitle: "Brewline" })),
      listCommentThreads: vi.fn(async () => ({
        items: [thread("y2", "Where can I buy the kettle?"), thread("y1", "What ratio for Chemex?")],
        nextPageToken: undefined,
      })),
    } satisfies YouTubeClient;

    const imported = await importVideoComments(client, "dQw4w9WgXcQ");
    const r = await drain(clock());

    expect(imported.inserted).toBe(2);
    expect(r).toMatchObject({ drafted: 2, failed: 0, stopped: "empty" });
    expect(await Reply.countDocuments()).toBe(2);
  });
});
