import { afterEach, describe, expect, it } from "vitest";
import type { LlmConfig } from "@/lib/ai/config";
import { draftPending } from "@/lib/drafting/queue";
import { claimNext, pauseKeyFor, pauseProvider, pausedUntil } from "@/lib/drafting/lease";
import { draftLeased, processComment } from "@/lib/drafts";
import { listComments } from "@/lib/comments";
import { Comment, ProviderPause, Reply } from "@/models";
import { draftedComment, seedBrandAndPost, setupTestDb } from "./db";

setupTestDb();

const FAKE: LlmConfig = { provider: "fake", model: "fake-rules-v1", apiKey: null, keySource: "none" };

afterEach(() => {
  delete process.env.FAKE_LLM_FAIL;
});

// A clock the test moves by hand. Starts just after "now", so comments
// created with the real time are already due.
function clock() {
  let t = Date.now() + 1000;
  return {
    now: () => new Date(t),
    advance: (ms: number) => {
      t += ms;
    },
    at: (ms = 0) => new Date(t + ms),
  };
}

async function newComments(n: number) {
  const { post } = await seedBrandAndPost();
  const docs = await Comment.insertMany(
    Array.from({ length: n }, (_, i) => ({
      postId: post._id,
      platform: "fake",
      externalId: `q-${i}`,
      authorName: `viewer${i}`,
      text: i % 2 ? "Where can I buy this?" : "What grind size for a V60?",
      publishedAt: new Date(),
    })),
  );
  return { post, ids: docs.map((d) => String(d._id)) };
}

const run = (c: ReturnType<typeof clock>, extra: Parameters<typeof draftPending>[0] = {}) =>
  draftPending({ config: FAKE, now: c.now, ...extra });

describe("draftPending", () => {
  it("drafts every due comment exactly once, even with two runs in parallel", async () => {
    const { ids } = await newComments(6);
    const c = clock();

    const [a, b] = await Promise.all([run(c), run(c)]);

    expect(a.drafted + b.drafted).toBe(6);
    expect(a.failed + b.failed).toBe(0);
    expect(await Reply.countDocuments()).toBe(6);
    for (const id of ids) {
      expect(await Comment.findById(id).lean()).toMatchObject({
        status: "drafted", attempts: 1, nextAttemptAt: null, leaseUntil: null, errorKind: null,
      });
    }
  });

  it("respects maxComments and reports what is left", async () => {
    await newComments(3);
    const r = await run(clock(), { maxComments: 2 });
    expect(r).toMatchObject({ drafted: 2, remaining: 1, pausedUntil: null });
  });

  it("drafts the preferred comment first (the test form's new comment jumps the backlog)", async () => {
    const { ids } = await newComments(3);
    const r = await run(clock(), { preferId: ids[2], maxComments: 1 });
    expect(r).toMatchObject({ drafted: 1, remaining: 2 });
    expect((await Comment.findById(ids[2]).lean())!.status).toBe("drafted");
  });

  it("takes a comment back from a worker whose lease ran out", async () => {
    const [id] = (await newComments(1)).ids;
    const c = clock();
    expect(await claimNext(c.now())).not.toBeNull(); // a worker that then crashes

    c.advance(60_000);
    expect((await run(c)).drafted).toBe(0); // lease still held

    c.advance(61_000); // 2 min lease is over
    expect((await run(c)).drafted).toBe(1);
    expect((await Comment.findById(id).lean())!.status).toBe("drafted");
  });

  it("pauses every run after a rate limit, then drafts once the wait is over", async () => {
    const { ids } = await newComments(3);
    const c = clock();
    process.env.FAKE_LLM_FAIL = "rate_limited:30000";

    const first = await run(c);
    expect(first).toMatchObject({ drafted: 0, failed: 1, pausedUntil: c.at(30_000), remaining: 2 });
    const failed = await Comment.findOne({ errorKind: "rate_limited" }).lean();
    expect(failed).toMatchObject({ status: "new", failures: 0, nextAttemptAt: c.at(30_000), leaseUntil: null });
    expect(failed!.lastError).toBe("The fake provider is rate-limiting this key. Try again in 30 s.");

    c.advance(10_000);
    expect(await run(c)).toMatchObject({ drafted: 0, failed: 0, pausedUntil: c.at(20_000) });

    delete process.env.FAKE_LLM_FAIL;
    c.advance(21_000);
    expect(await run(c)).toMatchObject({ drafted: 3, failed: 0, pausedUntil: null, remaining: 0 });
    expect(await Comment.countDocuments({ _id: { $in: ids }, status: "drafted", errorKind: null })).toBe(3);
  });

  it("times a rate limit from when the call failed, not when the comment was claimed", async () => {
    // Real run: Groq answered 429 "try again in 1 s" after 7 s of SDK retry,
    // so a wait timed from the claim had already passed and nothing paused.
    const [id] = (await newComments(1)).ids;
    const c = clock();
    const lease = (await claimNext(c.now()))!;
    process.env.FAKE_LLM_FAIL = "rate_limited:2000";

    await expect(draftLeased(lease, FAKE, () => c.at(7000))).rejects.toMatchObject({ kind: "rate_limited" });

    expect((await Comment.findById(id).lean())!.nextAttemptAt).toEqual(c.at(9000));
    expect(await pausedUntil(pauseKeyFor(FAKE)!, c.at(8000))).toEqual(c.at(9000));
  });

  it("backs off from an outage 30 s, 2 min, 10 min, then asks for a person", async () => {
    const [id] = (await newComments(1)).ids;
    const c = clock();
    process.env.FAKE_LLM_FAIL = "provider_down";
    const state = async () => Comment.findById(id).lean();

    await run(c);
    expect(await state()).toMatchObject({ failures: 1, nextAttemptAt: c.at(30_000) });

    c.advance(29_000);
    expect((await run(c)).failed).toBe(0); // not due yet

    for (const [wait, failures, next] of [
      [1_000, 2, 120_000],
      [120_000, 3, 600_000],
    ] as const) {
      c.advance(wait);
      await run(c);
      expect(await state()).toMatchObject({ failures, nextAttemptAt: c.at(next) });
    }

    c.advance(600_000);
    await run(c);
    expect(await state()).toMatchObject({
      status: "new", failures: 4, nextAttemptAt: null, errorKind: "provider_down",
      lastError: "The fake provider is not responding right now. Try again in a minute.",
    });

    c.advance(3_600_000);
    expect((await run(c)).failed).toBe(0); // stopped: no more automatic tries
  });

  it("stops at once on a bad key and leaves the other comments queued", async () => {
    await newComments(3);
    process.env.FAKE_LLM_FAIL = "bad_key";
    const r = await run(clock());
    expect(r).toMatchObject({ drafted: 0, failed: 1, remaining: 2 });
    expect(await Comment.countDocuments({ errorKind: "bad_key", nextAttemptAt: null })).toBe(1);
  });

  it("never claims approved or rejected comments", async () => {
    const { post } = await seedBrandAndPost();
    await Comment.create({
      postId: post._id, platform: "fake", externalId: "done", authorName: "a", text: "hi",
      publishedAt: new Date(), status: "rejected", nextAttemptAt: new Date(),
    });
    expect((await run(clock())).drafted).toBe(0);
  });

  it("makes comments from before the queue due", async () => {
    const { post } = await seedBrandAndPost();
    // Written past Mongoose, so no defaults: like a document from Day 4.
    await Comment.collection.insertOne({
      postId: post._id, platform: "fake", externalId: "old", authorName: "a", text: "Where can I buy this?",
      publishedAt: new Date(), status: "new", label: null, lastError: null, attempts: 0,
      createdAt: new Date(), updatedAt: new Date(),
    });
    expect((await run(clock())).drafted).toBe(1);
  });
});

describe("Draft and Regenerate buttons", () => {
  it("get 409 while a worker holds the comment", async () => {
    const [id] = (await newComments(1)).ids;
    const c = clock();
    await claimNext(c.now());
    await expect(processComment(id, FAKE, c.now)).rejects.toMatchObject({
      status: 409, message: "Already drafting this comment. The draft will appear in a moment.",
    });
  });

  it("let a person retry a comment the queue gave up on", async () => {
    const [id] = (await newComments(1)).ids;
    const c = clock();
    process.env.FAKE_LLM_FAIL = "bad_key";
    await run(c);
    expect(await Comment.findById(id).lean()).toMatchObject({ nextAttemptAt: null, failures: 1 });

    delete process.env.FAKE_LLM_FAIL;
    await processComment(id, FAKE, c.now);
    expect(await Comment.findById(id).lean()).toMatchObject({
      status: "drafted", failures: 0, errorKind: null, lastError: null, leaseUntil: null,
    });
  });

  it("keep the old draft when a Regenerate fails, and schedule nothing", async () => {
    const { post } = await seedBrandAndPost();
    const { commentId } = await draftedComment(post._id, { draftText: "Old draft - Brewline team" });
    process.env.FAKE_LLM_FAIL = "bad_output";

    await expect(processComment(commentId, FAKE)).rejects.toMatchObject({ kind: "bad_output" });
    expect(await Comment.findById(commentId).lean()).toMatchObject({
      status: "drafted", nextAttemptAt: null, leaseUntil: null, errorKind: "bad_output",
    });
    expect((await Reply.findOne({ commentId }).lean())!.draftText).toBe("Old draft - Brewline team");
  });
});

describe("shared pause", () => {
  it("is per provider and key, and never set for a visitor's own key", async () => {
    expect(pauseKeyFor(FAKE)).toBe("fake:none");
    expect(pauseKeyFor({ provider: "groq", model: "m", apiKey: "k", keySource: "server" })).toBe("groq:server");
    expect(pauseKeyFor({ provider: "groq", model: "m", apiKey: "k", keySource: "visitor" })).toBeNull();
  });

  it("is never shortened by a later, shorter rate limit", async () => {
    const c = clock();
    await pauseProvider("groq:server", c.at(60_000));
    await pauseProvider("groq:server", c.at(5_000));
    expect((await ProviderPause.findById("groq:server").lean())!.pausedUntil).toEqual(c.at(60_000));
    expect(await pausedUntil("groq:server", c.at(59_000))).toEqual(c.at(60_000));
    expect(await pausedUntil("groq:server", c.at(60_000))).toBeNull();
  });
});

describe("card states from listComments", () => {
  const stateOf = async (id: string, now: Date) => (await listComments(now)).find((c) => c.id === id)!.drafting;

  it("go queued, drafting, then nothing once drafted", async () => {
    const [id] = (await newComments(1)).ids;
    const c = clock();
    expect(await stateOf(id, c.now())).toEqual({ state: "queued", message: "Queued for a draft" });
    await claimNext(c.now());
    expect(await stateOf(id, c.now())).toMatchObject({ state: "drafting" });
    c.advance(121_000); // lease ran out
    await run(c);
    expect(await stateOf(id, c.now())).toBeNull();
  });

  it("show a rate limit as waiting and a rejected key as needs attention", async () => {
    const [a, b] = (await newComments(2)).ids;
    const c = clock();
    process.env.FAKE_LLM_FAIL = "rate_limited:30000";
    await run(c, { preferId: a, maxComments: 1 });
    expect(await stateOf(a, c.now())).toEqual({ state: "waiting", message: "Waiting for the fake provider", until: c.at(30_000).toISOString() });
    // b is due but the shared pause holds it, so it waits too instead of saying "Queued".
    expect(await stateOf(b, c.now())).toMatchObject({ state: "waiting", until: c.at(30_000).toISOString() });

    process.env.FAKE_LLM_FAIL = "bad_key";
    c.advance(31_000);
    await run(c, { preferId: b, maxComments: 1 });
    expect(await stateOf(b, c.now())).toEqual({
      state: "needs_attention", message: "The fake provider rejected the API key. Check Settings.",
    });
  });
});
