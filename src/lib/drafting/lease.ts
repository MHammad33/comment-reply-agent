import { isValidObjectId, type Types } from "mongoose";
import type { LlmConfig } from "@/lib/ai/config";
import { conflict, notFound } from "@/lib/errors";
import { Comment, ProviderPause, type CommentDoc } from "@/models";
import { LEASE_MS } from "./schedule";

// What a worker needs to draft one comment it holds.
export type LeasedComment = Pick<CommentDoc, "postId" | "authorName" | "text" | "status" | "failures"> & {
  _id: Types.ObjectId;
};
export type Lease = { comment: LeasedComment; until: Date };

// A lease that ran out (worker crashed) counts as free. null also matches a missing field.
const leaseFree = (now: Date) => ({ $or: [{ leaseUntil: null }, { leaseUntil: { $lte: now } }] });

// Takes the oldest due "new" comment, atomically: two workers never get the same one.
// preferId: try that comment first if it is due (a visitor's own test comment
// should not wait behind a backlog of imported ones).
export async function claimNext(now: Date, preferId?: string): Promise<Lease | null> {
  const until = new Date(now.getTime() + LEASE_MS);
  const due = { status: "new", nextAttemptAt: { $ne: null, $lte: now }, ...leaseFree(now) };
  const claim = (filter: object) =>
    Comment.findOneAndUpdate(
      filter,
      { $set: { leaseUntil: until } },
      { sort: { nextAttemptAt: 1, _id: 1 }, returnDocument: "after" },
    ).lean();

  const comment =
    (preferId && isValidObjectId(preferId) ? await claim({ ...due, _id: preferId }) : null) ?? (await claim(due));
  return comment ? { comment, until } : null;
}

// For the Draft and Regenerate buttons: the same lease, or a clear 409.
// A click is a person retrying, so earlier failures stop counting.
export async function acquireLease(commentId: string, now: Date): Promise<Lease> {
  if (!isValidObjectId(commentId)) throw notFound("Comment not found");
  const until = new Date(now.getTime() + LEASE_MS);
  const comment = await Comment.findOneAndUpdate(
    { _id: commentId, status: { $in: ["new", "drafted"] }, ...leaseFree(now) },
    { $set: { leaseUntil: until, failures: 0 } },
    { returnDocument: "after" },
  ).lean();
  if (comment) return { comment, until };

  const existing = await Comment.findById(commentId, { status: 1 }).lean();
  if (!existing) throw notFound("Comment not found");
  if (existing.status === "approved" || existing.status === "rejected") {
    throw conflict(`Comment is already ${existing.status}. It cannot be redrafted.`);
  }
  throw conflict("Already drafting this comment. The draft will appear in a moment.");
}

// Comments created before the queue existed have no nextAttemptAt: make them due.
export async function backfillDue(now: Date): Promise<number> {
  const r = await Comment.updateMany({ status: "new", nextAttemptAt: { $exists: false } }, { $set: { nextAttemptAt: now } });
  return r.modifiedCount;
}

// One shared pause per provider and key. A visitor's own key is used only for
// their own clicks, so its limits never pause the shared queue.
export function pauseKeyFor(config: LlmConfig): string | null {
  return config.keySource === "visitor" ? null : `${config.provider}:${config.keySource}`;
}

export async function pauseProvider(key: string, until: Date): Promise<void> {
  // $max: a shorter pause never cuts a longer one short.
  await ProviderPause.updateOne({ _id: key }, { $max: { pausedUntil: until } }, { upsert: true });
}

export async function pausedUntil(key: string, now: Date): Promise<Date | null> {
  const pause = await ProviderPause.findById(key).lean();
  return pause && pause.pausedUntil > now ? pause.pausedUntil : null;
}
