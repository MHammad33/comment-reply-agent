import { beforeEach, describe, expect, it } from "vitest";
import type { Types } from "mongoose";
import { assertCanDecide } from "@/lib/owner";
import { getTourComment } from "@/lib/tour";
import {
  CLAIM_TTL_MS,
  CLAIM_WINDOW_MS,
  claimAllowsApprove,
  claimComment,
  newYouTubeComments,
  openClaim,
  sealClaim,
} from "@/lib/tourClaim";
import { Comment, Reply } from "@/models";
import { draftedComment, seedBrandAndPost, setupTestDb } from "./db";

setupTestDb();

// A YouTube comment with a drafted reply, imported `ageMs` ago. The brand
// and post are seeded once per test.
let postId: Types.ObjectId | null = null;
beforeEach(() => {
  postId = null;
});
async function youtubeComment(ageMs = 0, text = "Where can I try it?") {
  postId ??= (await seedBrandAndPost()).post._id;
  const c = await draftedComment(postId, { text });
  const createdAt = new Date(Date.now() - ageMs);
  await Comment.collection.updateOne({ _id: c.comment._id }, { $set: { platform: "youtube", createdAt } });
  return { commentId: String(c.comment._id), replyId: String(c.replyId) };
}

describe("tour claim cookie", () => {
  it("opens to the comment id until it expires", () => {
    const now = new Date();
    const id = "6b16a5c7f06e333bd29a8f12";
    const sealed = sealClaim(id, now);
    expect(openClaim(sealed, now)).toBe(id);
    expect(openClaim(sealed, new Date(now.getTime() + CLAIM_TTL_MS + 1))).toBeNull();
  });

  it("rejects missing or tampered values", () => {
    const sealed = sealClaim("6b16a5c7f06e333bd29a8f12", new Date());
    expect(openClaim(undefined, new Date())).toBeNull();
    expect(openClaim(sealed.slice(0, -2) + "xx", new Date())).toBeNull();
    expect(openClaim("not-a-claim", new Date())).toBeNull();
  });
});

describe("claimComment", () => {
  it("claims a recent YouTube comment once", async () => {
    const { commentId } = await youtubeComment();
    expect(await claimComment(commentId, new Date())).toBe(true);
    expect(await claimComment(commentId, new Date())).toBe(false);
  });

  it("refuses old comments, sandbox comments and decided ones", async () => {
    const old = await youtubeComment(CLAIM_WINDOW_MS + 60_000);
    expect(await claimComment(old.commentId, new Date())).toBe(false);

    const sandbox = await draftedComment(postId!);
    expect(await claimComment(sandbox.commentId, new Date())).toBe(false);

    const decided = await youtubeComment();
    await Comment.updateOne({ _id: decided.commentId }, { status: "approved" });
    expect(await claimComment(decided.commentId, new Date())).toBe(false);
  });
});

describe("claimAllowsApprove", () => {
  it("allows only the claimed comment's draft", async () => {
    const mine = await youtubeComment();
    const other = await youtubeComment(0, "Someone else");
    expect(await claimAllowsApprove(mine.replyId, mine.commentId)).toBe(true);
    expect(await claimAllowsApprove(other.replyId, mine.commentId)).toBe(false);
    expect(await claimAllowsApprove(mine.replyId, null)).toBe(false);
  });

  it("stops once the reply is decided", async () => {
    const mine = await youtubeComment();
    await Reply.updateOne({ _id: mine.replyId }, { status: "approved" });
    expect(await claimAllowsApprove(mine.replyId, mine.commentId)).toBe(false);
  });

  it("leaves the owner lock in place for everything else", async () => {
    const mine = await youtubeComment();
    await expect(assertCanDecide(mine.replyId, false)).rejects.toMatchObject({ status: 403 });
  });
});

describe("tour status", () => {
  it("offers comments that arrived since the tour started, minus skipped and claimed", async () => {
    await youtubeComment(10 * 60_000, "before");
    const a = await youtubeComment(0, "first");
    const b = await youtubeComment(0, "second");
    const since = new Date(Date.now() - 60_000);
    const texts = async (skip: string[] = []) => (await newYouTubeComments(since, skip, new Date())).map((c) => c.text).sort();
    expect(await texts()).toEqual(["first", "second"]);
    expect(await texts([a.commentId])).toEqual(["second"]);
    await claimComment(b.commentId, new Date());
    expect(await texts()).toEqual(["first"]);
  });

  it("follows the claimed comment's reply", async () => {
    const mine = await youtubeComment();
    const t = await getTourComment(mine.commentId);
    expect(t).toMatchObject({ id: mine.commentId, text: "Where can I try it?", reply: { status: "draft" }, clicked: false });
  });
});
