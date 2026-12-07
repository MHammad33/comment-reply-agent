import { isValidObjectId, type Types } from "mongoose";
import { connectDb } from "@/lib/db";
import { conflict, notFound } from "@/lib/errors";
import { errInfo, logger } from "@/lib/log";
import { Comment, Post, Reply } from "@/models";
import { defaultAdapters, type Adapters, type PostTarget } from "./adapters";
import { CommentEditedError, failureOutcome } from "./outcome";
import { markCommentEdited } from "@/lib/youtube/changes";

// Posting queue: approved replies go out to the platform here, never inside
// the approve request. Runs from after() on approve and from the job.

export const POST_LEASE_MS = 2 * 60_000;

// A lease that ran out counts as free. null also matches a missing field.
const leaseFree = (now: Date) => ({ $or: [{ "post.leaseUntil": null }, { "post.leaseUntil": { $lte: now } }] });

// How long an approved reply waits before it goes out, so a slip can be undone.
export const UNDO_MS = 10_000;

// Set on approve or edit: due once the undo window is over.
export function pendingPost(now: Date, delayMs = 0) {
  const nextAt = new Date(now.getTime() + delayMs);
  return { state: "pending", attempts: 0, nextAt, leaseUntil: null, error: null, platformReplyId: null, url: null, at: null };
}

export type PostPendingOptions = {
  now?: () => Date;
  // Stop after this many attempts.
  maxReplies?: number;
  // Try this reply first (the one just approved).
  preferId?: string;
  adapters?: Adapters;
};

export type PostRun = { posted: number; failed: number; notPostable: number; waiting: number };

export async function postPending(opts: PostPendingOptions = {}): Promise<PostRun> {
  const now = opts.now ?? (() => new Date());
  const adapters = opts.adapters ?? (await defaultAdapters());
  const max = opts.maxReplies ?? 20;
  const run: PostRun = { posted: 0, failed: 0, notPostable: 0, waiting: 0 };
  await connectDb();

  run.failed += await failAbandoned(now());

  for (let i = 0; i < max; i++) {
    const reply = await claimNext(now(), i === 0 ? opts.preferId : undefined);
    if (!reply) break;
    run[await postOne(reply, adapters, now)]++;
  }
  return run;
}

type Claimed = { _id: Types.ObjectId; commentId: Types.ObjectId; finalText: string | null; post: { leaseUntil: Date | null } | null };

async function claimNext(now: Date, preferId?: string): Promise<Claimed | null> {
  const due = { "post.state": "pending", "post.nextAt": { $lte: now }, ...leaseFree(now) };
  const claim = (filter: object) =>
    Reply.findOneAndUpdate(
      filter,
      { $set: { "post.state": "posting", "post.leaseUntil": new Date(now.getTime() + POST_LEASE_MS) }, $inc: { "post.attempts": 1 } },
      { sort: { "post.nextAt": 1, _id: 1 }, returnDocument: "after", projection: { commentId: 1, finalText: 1, post: 1 } },
    ).lean<Claimed>();
  return (preferId && isValidObjectId(preferId) ? await claim({ ...due, _id: preferId }) : null) ?? (await claim(due));
}

// A worker died while posting: the reply may or may not be up. A person checks.
async function failAbandoned(now: Date): Promise<number> {
  const stuck = await Reply.find({ "post.state": "posting", "post.leaseUntil": { $lte: now } }, { commentId: 1 }).lean();
  let n = 0;
  for (const r of stuck) {
    const res = await Reply.updateOne(
      { _id: r._id, "post.state": "posting", "post.leaseUntil": { $lte: now } },
      { $set: { "post.state": "failed", "post.leaseUntil": null, "post.error": "Not sure it was posted. Check the platform, then Retry posting." } },
    );
    if (res.modifiedCount) {
      n++;
      await touchComment(r.commentId, now);
      logger.warn({ event: "post.abandoned", replyId: String(r._id) }, "Posting lease ran out");
    }
  }
  return n;
}

async function postOne(reply: Claimed, adapters: Adapters, now: () => Date): Promise<keyof PostRun> {
  const replyId = String(reply._id);
  const comment = await Comment.findById(reply.commentId, { platform: 1, externalId: 1, postId: 1, text: 1 }).lean();
  const post = comment ? await Post.findById(comment.postId, { externalId: 1, channelId: 1 }).lean() : null;
  const adapter = comment ? adapters[comment.platform] : undefined;
  const target: PostTarget | null =
    comment && post && reply.finalText
      ? {
          replyId,
          postId: String(comment.postId),
          postExternalId: post.externalId,
          postChannelId: post.channelId ?? null,
          commentId: String(comment._id),
          commentExternalId: comment.externalId,
          commentText: comment.text,
          text: reply.finalText,
        }
      : null;
  const why = !comment
    ? "The comment no longer exists."
    : !post
      ? "The post no longer exists."
      : !reply.finalText
        ? "There is no reply text."
        : !adapter
          ? notPostableReason(comment.platform)
          : (adapter.cannotPost?.(target!) ?? null);

  if (why || !comment || !adapter || !target) {
    await Reply.updateOne(
      { _id: reply._id, "post.state": "posting" },
      { $set: { "post.state": "not_postable", "post.leaseUntil": null, "post.error": why } },
    );
    if (comment) await touchComment(comment._id, now());
    logger.info({ event: "post.not_postable", replyId, reason: why }, "Reply not postable");
    return "notPostable";
  }

  try {
    const posted = await adapter.postReply(target);
    // No state filter: if a sweep marked it failed meanwhile, it did post after all.
    await Reply.updateOne(
      { _id: reply._id },
      {
        $set: {
          "post.state": "posted",
          "post.leaseUntil": null,
          "post.error": null,
          "post.platformReplyId": posted.platformReplyId,
          "post.url": posted.url,
          "post.at": now(),
        },
      },
    );
    await touchComment(comment._id, now());
    logger.info({ event: "post.posted", replyId, platform: comment.platform }, "Reply posted");
    return "posted";
  } catch (err) {
    const at = now();
    // Edited since approval: store the new text and draft again. The reply
    // was for the old words, so it goes; the card shows "Edited on YouTube".
    if (err instanceof CommentEditedError) {
      await markCommentEdited(comment._id, err.newText, at);
      logger.info({ event: "post.comment_edited", replyId, platform: comment.platform }, "Comment edited before posting");
      return "notPostable";
    }
    const outcome = failureOutcome(err, at, adapter.name);
    await Reply.updateOne(
      { _id: reply._id, "post.state": "posting" },
      {
        $set: {
          "post.state": outcome.state,
          "post.leaseUntil": null,
          "post.error": outcome.error,
          ...(outcome.state === "pending" ? { "post.nextAt": outcome.nextAt } : {}),
        },
      },
    );
    await touchComment(comment._id, at);
    logger.warn({ event: "post.failed", replyId, platform: comment.platform, next: outcome.state, err: errInfo(err) }, "Posting failed");
    return outcome.state === "pending" ? "waiting" : "failed";
  }
}

function notPostableReason(platform: string): string {
  return platform === "youtube" ? "YouTube isn't connected. Connect it in Settings, then Try again." : `Posting to ${platform} is not supported.`;
}

// The live feed follows comments' updatedAt: bump it so open inboxes refresh.
async function touchComment(commentId: Types.ObjectId, now: Date) {
  await Comment.updateOne({ _id: commentId }, { $set: { updatedAt: now } }, { timestamps: false });
}

// The Retry posting button. Only after a failure, or a not-postable reply
// (for example YouTube got connected since).
export async function retryPosting(replyId: string, now = new Date()): Promise<{ id: string; state: "pending" }> {
  if (!isValidObjectId(replyId)) throw notFound("Reply not found");
  await connectDb();
  const res = await Reply.findOneAndUpdate(
    { _id: replyId, "post.state": { $in: ["failed", "not_postable"] } },
    { $set: { "post.state": "pending", "post.nextAt": now, "post.error": null, "post.leaseUntil": null } },
    { returnDocument: "after", projection: { commentId: 1 } },
  ).lean();
  if (res) {
    await touchComment(res.commentId, now);
    return { id: replyId, state: "pending" };
  }
  const existing = await Reply.findById(replyId, { post: 1 }).lean();
  if (!existing) throw notFound("Reply not found");
  if (!existing.post) throw conflict("This reply is not approved, so there is nothing to post.");
  throw conflict(existing.post.state === "posted" ? "Already posted." : "Already posting this reply.");
}
