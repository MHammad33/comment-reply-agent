import { connectDb } from "@/lib/db";
import { Comment, type CommentStatus, type Label } from "@/models";

// The feed cursor is the newest updatedAt sent so far, sent as the SSE event id.
// Every poll looks back LOOKBACK_MS before the cursor, because updatedAt is set
// by the writing process before its write lands. A write stamped T1 can become
// visible after one stamped T2 > T1 was already sent (several writers, small
// clock skew). The stream skips changes it already sent in that window.
export const LOOKBACK_MS = 5_000;
// A browser cannot ask to replay more than this (bounds the work per connect).
export const MAX_REPLAY_MS = 10 * 60_000;
const PAGE = 50;
const MAX_PER_POLL = 500;

export type FeedChange = {
  id: string;
  status: CommentStatus;
  label: Label | null;
  updatedAt: Date;
};

// Start of the feed for a new connection: the Last-Event-ID if valid, clamped
// to the replay window and to now. Accepts the older "iso_objectId" form too.
export function startCursor(lastEventId: string | null, now = new Date()): Date {
  const at = lastEventId ? new Date(lastEventId.split("_")[0]) : null;
  if (!at || Number.isNaN(at.getTime())) return now;
  const min = now.getTime() - MAX_REPLAY_MS;
  return new Date(Math.min(Math.max(at.getTime(), min), now.getTime()));
}

// Every comment with updatedAt >= since, oldest change first. Pages by
// (updatedAt, _id) so a burst larger than one page is read in full.
export async function changesSince(since: Date): Promise<FeedChange[]> {
  await connectDb();
  const out: FeedChange[] = [];
  let after: { at: Date; id: unknown } | null = null;

  while (out.length < MAX_PER_POLL) {
    const filter: Record<string, unknown> = after
      ? { $or: [{ updatedAt: { $gt: after.at } }, { updatedAt: after.at, _id: { $gt: after.id } }] }
      : { updatedAt: { $gte: since } };
    const docs = await Comment.find(filter, { status: 1, label: 1, updatedAt: 1 })
      .sort({ updatedAt: 1, _id: 1 })
      .limit(PAGE)
      .lean();

    for (const d of docs) {
      out.push({ id: String(d._id), status: d.status, label: (d.label ?? null) as Label | null, updatedAt: d.updatedAt });
    }
    if (docs.length < PAGE) break;
    const last = docs[docs.length - 1];
    after = { at: last.updatedAt, id: last._id };
  }
  return out;
}
