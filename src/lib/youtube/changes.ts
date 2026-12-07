import type { Types } from "mongoose";
import { connectDb } from "@/lib/db";
import { logger } from "@/lib/log";
import { Comment, Link, Reply } from "@/models";
import type { YouTubeChannelClient } from "./client";

// Comments change on YouTube after import: authors edit or delete them.
// Imports never touch a stored comment, so these checks keep the inbox true:
// a reply is never approved, or posted, for words that are no longer there.

// Same text, ignoring spacing differences.
export const sameText = (a: string, b: string) => a.trim().replace(/\s+/g, " ") === b.trim().replace(/\s+/g, " ");

// Deleted on YouTube before anyone replied. Hidden from the inbox and never
// drafted; a draft waiting for it is dropped.
export async function markCommentRemoved(commentId: Types.ObjectId, now: Date) {
  await Comment.updateOne(
    { _id: commentId, removedAt: null },
    { $set: { removedAt: now, status: "rejected", nextAttemptAt: null, leaseUntil: null, updatedAt: now } },
    { timestamps: false },
  );
  await dropUnpostedReply(commentId);
  logger.info({ event: "youtube.comment_removed", commentId: String(commentId) }, "Comment deleted on YouTube");
}

// The author changed the text. Store the new text and draft again; any reply
// not posted yet was written for the old words, so it is dropped (with its
// unused tracked link). The card shows "Edited on YouTube".
export async function markCommentEdited(commentId: Types.ObjectId, text: string, now: Date) {
  await dropUnpostedReply(commentId);
  await Comment.updateOne(
    { _id: commentId },
    {
      $set: {
        text,
        editedAt: now,
        status: "new",
        label: null,
        nextAttemptAt: now,
        leaseUntil: null,
        lastError: null,
        errorKind: null,
        failures: 0,
        updatedAt: now,
      },
    },
    { timestamps: false },
  );
  logger.info({ event: "youtube.comment_edited", commentId: String(commentId) }, "Comment edited on YouTube, drafting again");
}

async function dropUnpostedReply(commentId: Types.ObjectId) {
  const reply = await Reply.findOne({ commentId, "post.state": { $ne: "posted" } }, { _id: 1 }).lean();
  if (!reply) return;
  await Link.deleteMany({ replyId: reply._id });
  await Reply.deleteOne({ _id: reply._id, "post.state": { $ne: "posted" } });
}

const OPEN_STATUSES = ["new", "drafted"] as const;
const BATCH = 50;

export type RefreshResult = { checked: number; removed: number; edited: number };

// Re-reads YouTube comments still waiting for a decision, up to 50 per call
// (1 quota unit each). Run with every channel import.
export async function refreshOpenComments(
  client: Pick<YouTubeChannelClient, "getComments">,
  now: Date,
  opts: { max?: number } = {},
): Promise<RefreshResult> {
  await connectDb();
  const open = await Comment.find(
    { platform: "youtube", status: { $in: OPEN_STATUSES }, removedAt: null },
    { externalId: 1, text: 1 },
  )
    .sort({ publishedAt: -1 })
    .limit(opts.max ?? 200)
    .lean();

  const result: RefreshResult = { checked: 0, removed: 0, edited: 0 };
  for (let i = 0; i < open.length; i += BATCH) {
    const batch = open.slice(i, i + BATCH);
    const live = new Map((await client.getComments(batch.map((c) => c.externalId))).map((c) => [c.id, c.text]));
    result.checked += batch.length;
    for (const c of batch) {
      if (!live.has(c.externalId)) {
        await markCommentRemoved(c._id, now);
        result.removed += 1;
        continue;
      }
      const text = live.get(c.externalId)?.trim();
      // No raw text from YouTube: cannot tell, so leave it.
      if (text && !sameText(text, c.text)) {
        await markCommentEdited(c._id, text, now);
        result.edited += 1;
      }
    }
  }
  return result;
}
