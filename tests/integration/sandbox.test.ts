import { beforeEach, describe, expect, it, vi } from "vitest";

// after() needs a live Next.js request. Here it is a no-op: drafting is
// covered by the queue tests.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: () => {},
}));

import { POST as postComment } from "@/app/api/comments/route";
import { approveReply, editReply } from "@/lib/drafts";
import { postPending } from "@/lib/posting/queue";
import { rateLimit } from "@/lib/rateLimit";
import { getSandboxThread, listSandboxPosts } from "@/lib/sandbox";
import { Comment, Post, Reply } from "@/models";
import { draftedComment, seedBrandAndPost, setupTestDb } from "./db";

setupTestDb();

beforeEach(() => {
  process.env.KEY_ENCRYPTION_SECRET ||= "x".repeat(32);
});

const comment = (postId: string, ip: string, text = "Does it ship to Canada?") =>
  postComment(
    new Request("http://localhost/api/comments", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify({ postId, authorName: "chris_b", text }),
    }),
  );

describe("sandbox thread", () => {
  it("shows every comment newest first, and a reply only once it is posted", async () => {
    const { post } = await seedBrandAndPost();
    const a = await draftedComment(post._id, { text: "First" });
    const b = await draftedComment(post._id, { text: "Second" });
    const c = await draftedComment(post._id, { text: "Third" });
    // Made first, but arrived last: order follows createdAt, not insertion.
    await Comment.collection.updateOne({ _id: a.comment._id }, { $set: { createdAt: new Date(Date.now() + 60_000) } });

    await approveReply(b.replyId); // approved, not yet posted
    await editReply(c.replyId, "Yes! {{link}}");
    await postPending({ preferId: c.replyId, maxReplies: 1 });

    const thread = (await getSandboxThread(String(post._id)))!;
    expect(thread.post.title).toBe("Meet the S2 grinder");
    expect(thread.comments.map((x) => x.text)).toEqual(["First", "Third", "Second"]);
    const [first, third, second] = thread.comments;
    expect(third.reply!.text).toMatch(/^Yes! http:\/\/localhost:3000\/r\/[A-Za-z0-9]{8}$/);
    expect(second.reply).toBeNull();
    expect(first.reply).toBeNull();

    // Once the queue gets to it, it shows too.
    await postPending();
    expect((await getSandboxThread(String(post._id)))!.comments[2].reply).not.toBeNull();
  });

  it("is only for sandbox posts", async () => {
    const { post, brand } = await seedBrandAndPost();
    const yt = await Post.create({ brandId: brand._id, platform: "youtube", externalId: "vid", title: "YT", url: "https://youtu.be/x" });
    expect(await getSandboxThread(String(yt._id))).toBeNull();
    expect(await getSandboxThread("nope")).toBeNull();
    expect((await listSandboxPosts()).map((p) => p.id)).toEqual([String(post._id)]);
  });

  it("links a posted sandbox reply to its comment on the page", async () => {
    const { post } = await seedBrandAndPost();
    const { replyId, commentId } = await draftedComment(post._id);
    await approveReply(replyId);
    await postPending();
    const thread = (await getSandboxThread(String(post._id)))!;
    expect(thread.comments[0].reply).not.toBeNull();
    expect((await Reply.findById(replyId).lean())!.post!.url).toBe(`/sandbox/${post._id}#c-${commentId}`);
  });
});

describe("commenting on the sandbox", () => {
  it("adds a queued fake comment", async () => {
    const { post } = await seedBrandAndPost();
    const res = await comment(String(post._id), "203.0.113.7");
    expect(res.status).toBe(201);
    const { id } = await res.json();
    expect(await Comment.findById(id).lean()).toMatchObject({ platform: "fake", status: "new", authorName: "chris_b" });
  });

  it("refuses comments on a YouTube post", async () => {
    const { brand } = await seedBrandAndPost();
    const yt = await Post.create({ brandId: brand._id, platform: "youtube", externalId: "vid", title: "YT", url: "https://youtu.be/x" });
    expect((await comment(String(yt._id), "203.0.113.7")).status).toBe(404);
    expect(await Comment.countDocuments()).toBe(0);
  });

  it("allows 5 comments per visitor per 10 minutes; the 6th gets a plain 429", async () => {
    const { post } = await seedBrandAndPost();
    for (let i = 0; i < 5; i++) expect((await comment(String(post._id), "203.0.113.7", `c${i}`)).status).toBe(201);

    const sixth = await comment(String(post._id), "203.0.113.7", "c5");
    expect(sixth.status).toBe(429);
    expect((await sixth.json()).error).toMatch(/^Too many comments from you\. Try again in \d+ min\.$/);
    expect(await Comment.countDocuments()).toBe(5);

    // Another visitor is not affected.
    expect((await comment(String(post._id), "198.51.100.2")).status).toBe(201);
  });

  it("counts parallel requests exactly, and opens a new window later", async () => {
    const key = "test:visitor";
    const limit = { max: 5, windowMs: 10 * 60_000 };
    const now = new Date("2026-12-05T10:00:00Z");
    const results = await Promise.allSettled(Array.from({ length: 8 }, () => rateLimit(key, limit, now)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(5);
    expect(results.filter((r) => r.status === "rejected").every((r) => (r as PromiseRejectedResult).reason.status === 429)).toBe(true);

    await expect(rateLimit(key, limit, new Date("2026-12-05T10:10:00Z"))).resolves.toBeUndefined();
  });
});
