import { randomUUID } from "node:crypto";
import { isValidObjectId } from "mongoose";
import { z } from "zod";
import { connectDb } from "@/lib/db";
import { notFound } from "@/lib/errors";
import { resolveLlmConfig, serverProviderName } from "@/lib/ai/config";
import { pauseKeyFor, pausedUntil } from "@/lib/drafting/lease";
import { draftingState, type DraftingState } from "@/lib/drafting/state";
import { thinDraft, type ThinDraft } from "@/lib/ai/thin";
import {
  Brand,
  Comment,
  Post,
  Reply,
  type CommentStatus,
  type Label,
  type Platform,
  type PostState,
  type ProviderId,
  type ReplyStatus,
  type RiskFlag,
} from "@/models";

export type ReplyView = {
  id: string;
  draftText: string | null;
  finalText: string | null;
  reason: string;
  flags: RiskFlag[];
  // Only a link and the sign-off: approving would post a bare link.
  thin: ThinDraft | null;
  status: ReplyStatus;
  provider: ProviderId;
  model: string;
  latencyMs: number;
  // Null until approved, and on replies approved before posting existed.
  post: PostView | null;
};

export type PostView = {
  state: PostState;
  // Why it is waiting, failed or not postable.
  error: string | null;
  // When a waiting reply is tried again.
  nextAt: string | null;
  url: string | null;
  at: string | null;
};

export type CommentListItem = {
  id: string;
  postId: string;
  postTitle: string;
  platform: Platform;
  authorName: string;
  text: string;
  status: CommentStatus;
  label: Label | null;
  lastError: string | null;
  // Queued, drafting, waiting or needs attention. Null once drafted and idle.
  drafting: DraftingState | null;
  publishedAt: string;
  // When it reached the inbox (inbox "waiting" counts from here) and last changed.
  createdAt: string;
  updatedAt: string;
  // Approved, not posting yet: Undo works until then (UNDO_MS after approval).
  undoUntil: string | null;
  // The author edited it on the platform after import; it was drafted again.
  editedAt: string | null;
  reply: ReplyView | null;
};

// Newest first. Loads everything: fine for tens of comments.
// At 10x, switch to cursor pagination on (postId, publishedAt).
// platform: only comments from there (the Inbox tabs). Default: all.
export async function listComments(now = new Date(), opts: { platform?: Platform } = {}): Promise<CommentListItem[]> {
  await connectDb();
  const providerName = serverProviderName();
  const paused = await serverPause(now);

  const [comments, posts, replies, brand] = await Promise.all([
    // Comments deleted on the platform before anyone replied are left out.
    Comment.find({ removedAt: null, ...(opts.platform ? { platform: opts.platform } : {}) }).sort({ publishedAt: -1 }).lean(),
    Post.find({}, { title: 1 }).lean(),
    Reply.find().lean(),
    Brand.findOne({}, { signOff: 1 }).sort({ createdAt: 1 }).lean(),
  ]);
  const signOff = brand?.signOff ?? "";
  const titleById = new Map(posts.map((p) => [String(p._id), p.title]));
  const replyByComment = new Map(replies.map((r) => [String(r.commentId), r]));

  return comments.map((c) => {
    const r = replyByComment.get(String(c._id));
    return {
      id: String(c._id),
      postId: String(c.postId),
      postTitle: titleById.get(String(c.postId)) ?? "(unknown post)",
      platform: c.platform,
      authorName: c.authorName,
      text: c.text,
      status: c.status,
      label: (c.label ?? null) as Label | null,
      lastError: c.lastError ?? null,
      drafting: draftingState(
        {
          status: c.status,
          nextAttemptAt: c.nextAttemptAt ?? null,
          leaseUntil: c.leaseUntil ?? null,
          errorKind: c.errorKind ?? null,
          lastError: c.lastError ?? null,
        },
        now,
        providerName,
        paused,
      ),
      publishedAt: c.publishedAt.toISOString(),
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
      editedAt: c.editedAt ? c.editedAt.toISOString() : null,
      undoUntil:
        c.status === "approved" && r?.post?.state === "pending" && r.post.attempts === 0 && r.post.nextAt
          ? r.post.nextAt.toISOString()
          : null,
      reply: r
        ? {
            id: String(r._id),
            draftText: r.draftText ?? null,
            finalText: r.finalText ?? null,
            reason: r.reason ?? "",
            flags: (r.flags ?? []) as RiskFlag[],
            thin: r.status === "draft" ? thinDraft(r.draftText ?? null, signOff) : null,
            status: r.status,
            provider: r.provider,
            model: r.model,
            latencyMs: r.latencyMs,
            post: r.post
              ? {
                  state: r.post.state as PostState,
                  error: r.post.error ?? null,
                  nextAt: r.post.nextAt ? r.post.nextAt.toISOString() : null,
                  url: r.post.url ?? null,
                  at: r.post.at ? r.post.at.toISOString() : null,
                }
              : null,
          }
        : null,
    };
  });
}

// When automatic drafting (server key) is paused by a rate or daily limit.
async function serverPause(now: Date): Promise<Date | null> {
  let key: string | null;
  try {
    key = pauseKeyFor(resolveLlmConfig(null));
  } catch {
    return null; // no server key: nothing drafts automatically, so nothing is paused
  }
  return key ? pausedUntil(key, now) : null;
}

export const newCommentSchema = z.object({
  postId: z.string(),
  authorName: z.string().trim().min(1).max(80),
  text: z.string().trim().min(1).max(1000),
});
export type NewComment = z.infer<typeof newCommentSchema>;

// A visitor's comment on a sandbox post (platform "fake"). Never on a
// YouTube post: those comments come from YouTube itself.
// Re-seeding removes these, like all platform "fake" data.
export async function createComment(input: NewComment): Promise<{ id: string }> {
  if (!isValidObjectId(input.postId)) throw notFound("Post not found");
  await connectDb();
  const post = await Post.exists({ _id: input.postId, platform: "fake" });
  if (!post) throw notFound("Post not found");

  const comment = await Comment.create({
    postId: input.postId,
    platform: "fake",
    externalId: `sim-${randomUUID()}`,
    authorName: input.authorName,
    text: input.text,
    publishedAt: new Date(),
  });
  return { id: String(comment._id) };
}
