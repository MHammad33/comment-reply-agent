import { randomUUID } from "node:crypto";
import { isValidObjectId } from "mongoose";
import { z } from "zod";
import { connectDb } from "@/lib/db";
import { notFound } from "@/lib/errors";
import {
  Comment,
  Post,
  Reply,
  type CommentStatus,
  type Label,
  type Platform,
  type ProviderId,
  type ReplyStatus,
} from "@/models";

export type ReplyView = {
  id: string;
  draftText: string | null;
  finalText: string | null;
  reason: string;
  status: ReplyStatus;
  provider: ProviderId;
  model: string;
  latencyMs: number;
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
  publishedAt: string;
  reply: ReplyView | null;
};

// Newest first. Loads everything: fine for tens of comments.
// At 10x, switch to cursor pagination on (postId, publishedAt).
export async function listComments(): Promise<CommentListItem[]> {
  await connectDb();

  const [comments, posts, replies] = await Promise.all([
    Comment.find().sort({ publishedAt: -1 }).lean(),
    Post.find({}, { title: 1 }).lean(),
    Reply.find().lean(),
  ]);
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
      publishedAt: c.publishedAt.toISOString(),
      reply: r
        ? {
            id: String(r._id),
            draftText: r.draftText ?? null,
            finalText: r.finalText ?? null,
            reason: r.reason ?? "",
            status: r.status,
            provider: r.provider,
            model: r.model,
            latencyMs: r.latencyMs,
          }
        : null,
    };
  });
}

export const newCommentSchema = z.object({
  postId: z.string(),
  authorName: z.string().trim().min(1).max(80),
  text: z.string().trim().min(1).max(1000),
});
export type NewComment = z.infer<typeof newCommentSchema>;

// A test comment on a fake post. Real comments arrive from YouTube on Day 4.
// Re-seeding removes these, like all platform "fake" data.
export async function createComment(input: NewComment): Promise<{ id: string }> {
  if (!isValidObjectId(input.postId)) throw notFound("Post not found");
  await connectDb();
  const post = await Post.exists({ _id: input.postId });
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

export async function listPostOptions(): Promise<{ id: string; title: string }[]> {
  await connectDb();
  const posts = await Post.find({}, { title: 1 }).sort({ createdAt: 1 }).lean();
  return posts.map((p) => ({ id: String(p._id), title: p.title }));
}
