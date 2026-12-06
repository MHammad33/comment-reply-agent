import { isValidObjectId } from "mongoose";
import { connectDb } from "@/lib/db";
import { AppError, badRequest, conflict, notFound } from "@/lib/errors";
import { ProviderError } from "@/lib/ai/errors";
import { triageComment } from "@/lib/ai/llm";
import { acquireLease, pauseKeyFor, pauseProvider, type Lease } from "@/lib/drafting/lease";
import { afterFailure } from "@/lib/drafting/schedule";
import { withSignOff } from "@/lib/ai/signOff";
import { riskFlags } from "@/lib/ai/flags";
import { fillLinkPlaceholder, lengthWithLinks } from "@/lib/links";
import type { LlmConfig } from "@/lib/ai/config";
import { Brand, Comment, Post, Reply, type Label, type ReplyStatus, type RiskFlag } from "@/models";
import { errInfo, logger } from "@/lib/log";
import { pendingPost } from "@/lib/posting/queue";

export type ReplySummary = {
  id: string;
  commentId: string;
  label: Label;
  draftText: string | null;
  finalText: string | null;
  flags: RiskFlag[];
  status: ReplyStatus;
  latencyMs: number;
};

function assertId(id: string, what: string) {
  if (!isValidObjectId(id)) throw notFound(`${what} not found`);
}

// The Draft and Regenerate buttons: label the comment and (re)draft its reply.
// Allowed until a human decides. Takes the same lease as the drafting queue,
// so a click never runs a second LLM call next to a background one.
export async function processComment(
  commentId: string,
  config: LlmConfig,
  now: () => Date = () => new Date(),
): Promise<ReplySummary> {
  assertId(commentId, "Comment");
  await connectDb();
  const lease = await acquireLease(commentId, now());
  return draftLeased(lease, config, now);
}

// Drafts a comment this worker holds the lease on, then releases it.
// On failure: saves a plain message and when to try again (schedule.ts),
// pauses the shared provider key on a rate limit, and rethrows.
// now is a clock, read again when a call fails: the call can take seconds
// (the SDK's own retry), and "try again in 2 s" counts from the failure.
export async function draftLeased(lease: Lease, config: LlmConfig, now: () => Date = () => new Date()): Promise<ReplySummary> {
  const { comment } = lease;
  const commentId = String(comment._id);

  let result;
  let signOff = "";
  try {
    const post = await Post.findById(comment.postId).lean();
    if (!post) throw notFound("Post for this comment not found");
    const brand = await Brand.findById(post.brandId).lean();
    if (!brand) throw notFound("Brand for this post not found");
    signOff = brand.signOff ?? "";

    result = await triageComment(config, {
      brandName: brand.name,
      voice: brand.voice,
      facts: brand.facts ?? "",
      postTitle: post.title,
      authorName: comment.authorName,
      commentText: comment.text,
    });
  } catch (err) {
    await recordFailure(lease, config, err, now());
    throw err;
  }

  const { triage } = result;
  // From the model's own words, before the sign-off: a brand's sign-off never trips a rule.
  const flags = riskFlags(triage.reply);
  const reply = await Reply.findOneAndUpdate(
    { commentId: comment._id },
    {
      draftText: withSignOff(triage.reply, signOff),
      reason: triage.reason,
      flags,
      finalText: null,
      status: "draft",
      provider: config.provider,
      model: config.model,
      keySource: config.keySource,
      latencyMs: result.latencyMs,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
    },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );

  // Never flips a comment a human decided in the meantime.
  await Comment.updateOne(
    { _id: comment._id, status: { $in: ["new", "drafted"] } },
    {
      $set: {
        label: triage.label,
        status: "drafted",
        lastError: null,
        errorKind: null,
        failures: 0,
        nextAttemptAt: null,
        leaseUntil: null,
      },
      $inc: { attempts: 1 },
    },
  );

  return {
    id: String(reply!._id),
    commentId,
    label: triage.label,
    draftText: reply!.draftText ?? null,
    finalText: null,
    flags,
    status: "draft",
    latencyMs: result.latencyMs,
  };
}

const UNEXPECTED = "Drafting failed unexpectedly. Try again.";

async function recordFailure(lease: Lease, config: LlmConfig, err: unknown, now: Date) {
  const { comment, until } = lease;
  // Anything that is not a provider error (a missing post, a bug) is treated
  // like an unusable answer: one retry, then a person looks at it.
  const kind = err instanceof ProviderError ? err.kind : "bad_output";
  const retryAfterMs = err instanceof ProviderError ? err.retryAfterMs : null;
  const message = err instanceof AppError ? err.message : UNEXPECTED;

  const key = pauseKeyFor(config);
  if (key && (kind === "rate_limited" || kind === "daily_cap")) {
    await pauseProvider(key, new Date(now.getTime() + (retryAfterMs ?? 0)));
  }

  // Only a "new" comment is retried by the queue. A failed Regenerate keeps its old draft.
  const outcome =
    comment.status === "new"
      ? afterFailure(kind, retryAfterMs, comment.failures ?? 0, now)
      : { nextAttemptAt: null, failures: comment.failures ?? 0 };

  // Only while this worker still holds the lease, so a stale worker never
  // overwrites the result of the one that took over.
  await Comment.updateOne(
    { _id: comment._id, leaseUntil: until },
    {
      $set: {
        lastError: message,
        errorKind: kind,
        nextAttemptAt: outcome.nextAttemptAt,
        failures: outcome.failures,
        leaseUntil: null,
      },
      $inc: { attempts: 1 },
    },
  );
  logger.warn(
    {
      event: "draft.failed",
      commentId: String(comment._id),
      kind,
      failures: outcome.failures,
      nextAttemptAt: outcome.nextAttemptAt,
      err: errInfo(err),
    },
    "Drafting failed",
  );
}

type Decision = "approve" | "edit" | "reject";

const MAX_REPLY_LENGTH = 1000;

// Only a reply still in "draft" can be decided. The status filter in the
// update makes this atomic: two clicks cannot both win.
// delayMs: how long the reply waits before posting (the undo window). The
// routes pass UNDO_MS; scripts and tests post at once.
async function decide(replyId: string, decision: Decision, text?: string, delayMs = 0) {
  assertId(replyId, "Reply");
  await connectDb();

  const current = await Reply.findById(replyId, { draftText: 1, status: 1, commentId: 1 }).lean();

  let update: Record<string, unknown>;
  const filter: Record<string, unknown> = { _id: replyId, status: "draft" };
  if (decision === "approve") {
    // Approve exactly the text the reviewer saw. If a regenerate changed it
    // in between, the filter misses and the reviewer gets a 409.
    filter.draftText = current?.draftText ?? { $ne: null };
    update = { status: "approved", finalText: current?.draftText ?? null, post: pendingPost(new Date(), delayMs) };
  } else if (decision === "edit") {
    const clean = (text ?? "").trim();
    if (!clean) throw badRequest("Reply text cannot be empty");
    if (clean.length > MAX_REPLY_LENGTH) throw badRequest(`Reply text is too long (max ${MAX_REPLY_LENGTH} characters)`);
    update = { status: "edited", finalText: clean, post: pendingPost(new Date(), delayMs) };
  } else {
    update = { status: "rejected", finalText: null };
  }

  // Swap {{link}} for a tracked short link. Only for a reply still in draft,
  // so a decided reply never gets a link it will not use.
  const finalText = update.finalText as string | null;
  if (current && current.status === "draft" && finalText) {
    // Checked before the link is created, so a too-long reply leaves no link behind.
    if (lengthWithLinks(finalText) > MAX_REPLY_LENGTH) {
      throw badRequest(`Reply is too long once the tracked link is added (max ${MAX_REPLY_LENGTH} characters)`);
    }
    update.finalText = await fillLinkPlaceholder(finalText, current._id, current.commentId);
  }

  update.decidedAt = new Date();
  const reply = await Reply.findOneAndUpdate(filter, update, { returnDocument: "after" });
  if (!reply) {
    const existing = await Reply.findById(replyId).lean();
    if (!existing) throw notFound("Reply not found");
    if (existing.status !== "draft") throw conflict(`Reply is already ${existing.status}`);
    throw conflict("There is no suggested reply to approve. Edit to write one, or reject.");
  }

  await Comment.updateOne(
    { _id: reply.commentId },
    { status: decision === "reject" ? "rejected" : "approved" },
  );

  return {
    id: String(reply._id),
    status: reply.status as ReplyStatus,
    finalText: reply.finalText ?? null,
  };
}

// Takes an approval back while the reply has not started posting: it is a
// draft again, as if never approved. The claim in the posting queue and this
// update both need "pending" with no attempt yet, so only one of them wins.
// An edit is dropped too; the tracked link made for it stays unused.
export async function undoDecision(replyId: string) {
  assertId(replyId, "Reply");
  await connectDb();
  const reply = await Reply.findOneAndUpdate(
    { _id: replyId, status: { $in: ["approved", "edited"] }, "post.state": "pending", "post.attempts": 0 },
    { $set: { status: "draft", finalText: null, post: null, decidedAt: null } },
    { returnDocument: "after" },
  );
  if (!reply) {
    const existing = await Reply.findById(replyId).lean();
    if (!existing) throw notFound("Reply not found");
    throw conflict(existing.status === "draft" ? "Reply is not approved" : "Too late to undo: the reply is already being posted.");
  }
  await Comment.updateOne({ _id: reply.commentId, status: "approved" }, { status: "drafted" });
  return { id: String(reply._id), status: reply.status as ReplyStatus };
}

export const approveReply = (replyId: string, delayMs = 0) => decide(replyId, "approve", undefined, delayMs);
export const editReply = (replyId: string, text: string, delayMs = 0) => decide(replyId, "edit", text, delayMs);
export const rejectReply = (replyId: string) => decide(replyId, "reject");
