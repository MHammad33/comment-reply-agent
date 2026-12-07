import { isValidObjectId } from "mongoose";
import { connectDb } from "@/lib/db";
import { decrypt, encrypt } from "@/lib/crypto";
import type { Limit } from "@/lib/rateLimit";
import { Comment, Reply } from "@/models";

// The tour lets a visitor approve the reply to their own YouTube comment, so
// they see a real reply from the channel land under it. Approving posts as the
// owner's channel, so this is kept narrow:
// - they claim one comment that arrived in the last 30 minutes and that no
//   one else has claimed;
// - the claim lives in an encrypted, HttpOnly cookie for 30 minutes;
// - it allows Approve and Reject of the AI draft, and Regenerate. Never
//   Edit (no visitor text posted as the channel), Undo or Retry.

export const TOUR_CLAIM_COOKIE = "tour_claim";
export const CLAIM_TTL_MS = 30 * 60_000;
// Only comments imported this recently can be claimed.
export const CLAIM_WINDOW_MS = 30 * 60_000;
export const TOUR_CLAIM_LIMIT: Limit = { max: 5, windowMs: 10 * 60_000, what: "tries" };

export function sealClaim(commentId: string, now: Date): string {
  return encrypt(JSON.stringify({ c: commentId, exp: now.getTime() + CLAIM_TTL_MS }));
}

// The claimed comment id, or null when missing, tampered with or expired.
export function openClaim(value: string | undefined, now: Date): string | null {
  if (!value) return null;
  const raw = decrypt(value);
  if (!raw) return null;
  try {
    const { c, exp } = JSON.parse(raw) as { c?: unknown; exp?: unknown };
    return typeof c === "string" && isValidObjectId(c) && typeof exp === "number" && exp > now.getTime() ? c : null;
  } catch {
    return null;
  }
}

// Marks the comment as claimed. False when it is not a recent, open YouTube
// comment, or someone already claimed it.
export async function claimComment(commentId: string, now: Date): Promise<boolean> {
  if (!isValidObjectId(commentId)) return false;
  await connectDb();
  const res = await Comment.updateOne(
    {
      _id: commentId,
      platform: "youtube",
      tourClaimedAt: null,
      removedAt: null,
      status: { $in: ["new", "drafted"] },
      createdAt: { $gte: new Date(now.getTime() - CLAIM_WINDOW_MS) },
    },
    { $set: { tourClaimedAt: now } },
    { timestamps: false },
  );
  return res.modifiedCount === 1;
}

// Whether a visitor holding a claim on claimedCommentId may approve or reject this reply.
export async function claimAllowsApprove(replyId: string, claimedCommentId: string | null): Promise<boolean> {
  if (!claimedCommentId || !isValidObjectId(replyId)) return false;
  await connectDb();
  const reply = await Reply.findById(replyId, { commentId: 1, status: 1 }).lean();
  return !!reply && reply.status === "draft" && String(reply.commentId) === claimedCommentId;
}

export type TourCandidate = { id: string; authorName: string; text: string };

// YouTube comments that arrived since the visitor started the tour and are
// still free to claim, newest first.
export async function newYouTubeComments(since: Date, skip: string[], now: Date): Promise<TourCandidate[]> {
  await connectDb();
  const from = new Date(Math.max(since.getTime(), now.getTime() - CLAIM_WINDOW_MS));
  const rows = await Comment.find(
    {
      platform: "youtube",
      tourClaimedAt: null,
      removedAt: null,
      status: { $in: ["new", "drafted"] },
      createdAt: { $gte: from },
      _id: { $nin: skip.filter((id) => isValidObjectId(id)) },
    },
    { authorName: 1, text: 1 },
  )
    .sort({ createdAt: -1 })
    .limit(3)
    .lean();
  return rows.map((c) => ({ id: String(c._id), authorName: c.authorName, text: c.text }));
}
