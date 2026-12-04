import { isValidObjectId } from "mongoose";
import { connectDb } from "@/lib/db";
import { badRequest, conflict, notFound } from "@/lib/errors";
import { triageComment } from "@/lib/ai/llm";
import { withSignOff } from "@/lib/ai/signOff";
import { fillLinkPlaceholder, lengthWithLinks } from "@/lib/links";
import type { LlmConfig } from "@/lib/ai/config";
import { Brand, Comment, Post, Reply, type Label, type ReplyStatus } from "@/models";
import { errInfo, logger } from "@/lib/log";

export type ReplySummary = {
  id: string;
  commentId: string;
  label: Label;
  draftText: string | null;
  finalText: string | null;
  status: ReplyStatus;
  latencyMs: number;
};

function assertId(id: string, what: string) {
  if (!isValidObjectId(id)) throw notFound(`${what} not found`);
}

// Labels the comment and (re)drafts its reply. Allowed until a human decides.
export async function processComment(commentId: string, config: LlmConfig): Promise<ReplySummary> {
  assertId(commentId, "Comment");
  await connectDb();

  const comment = await Comment.findById(commentId);
  if (!comment) throw notFound("Comment not found");
  if (comment.status === "approved" || comment.status === "rejected") {
    throw conflict(`Comment is already ${comment.status}. It cannot be redrafted.`);
  }

  const post = await Post.findById(comment.postId).lean();
  if (!post) throw notFound("Post for this comment not found");
  const brand = await Brand.findById(post.brandId).lean();
  if (!brand) throw notFound("Brand for this post not found");

  let result;
  try {
    result = await triageComment(config, {
      brandName: brand.name,
      voice: brand.voice,
      postTitle: post.title,
      authorName: comment.authorName,
      commentText: comment.text,
    });
  } catch (err) {
    comment.lastError = err instanceof Error ? err.message : String(err);
    comment.attempts = (comment.attempts ?? 0) + 1;
    await comment.save();
    logger.warn({ event: "draft.failed", commentId, attempts: comment.attempts, err: errInfo(err) }, "Drafting failed");
    throw err;
  }

  const { triage } = result;
  const reply = await Reply.findOneAndUpdate(
    { commentId: comment._id },
    {
      draftText: withSignOff(triage.reply, brand.signOff ?? ""),
      reason: triage.reason,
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

  comment.label = triage.label;
  comment.status = "drafted";
  comment.lastError = null;
  comment.attempts = (comment.attempts ?? 0) + 1;
  await comment.save();

  return {
    id: String(reply!._id),
    commentId: String(comment._id),
    label: triage.label,
    draftText: reply!.draftText ?? null,
    finalText: null,
    status: "draft",
    latencyMs: result.latencyMs,
  };
}

type Decision = "approve" | "edit" | "reject";

const MAX_REPLY_LENGTH = 1000;

// Only a reply still in "draft" can be decided. The status filter in the
// update makes this atomic: two clicks cannot both win.
async function decide(replyId: string, decision: Decision, text?: string) {
  assertId(replyId, "Reply");
  await connectDb();

  const current = await Reply.findById(replyId, { draftText: 1, status: 1, commentId: 1 }).lean();

  let update: Record<string, unknown>;
  const filter: Record<string, unknown> = { _id: replyId, status: "draft" };
  if (decision === "approve") {
    // Approve exactly the text the reviewer saw. If a regenerate changed it
    // in between, the filter misses and the reviewer gets a 409.
    filter.draftText = current?.draftText ?? { $ne: null };
    update = { status: "approved", finalText: current?.draftText ?? null };
  } else if (decision === "edit") {
    const clean = (text ?? "").trim();
    if (!clean) throw badRequest("Reply text cannot be empty");
    if (clean.length > MAX_REPLY_LENGTH) throw badRequest(`Reply text is too long (max ${MAX_REPLY_LENGTH} characters)`);
    update = { status: "edited", finalText: clean };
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

export const approveReply = (replyId: string) => decide(replyId, "approve");
export const editReply = (replyId: string, text: string) => decide(replyId, "edit", text);
export const rejectReply = (replyId: string) => decide(replyId, "reject");
