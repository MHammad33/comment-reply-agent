import { connectDb } from "@/lib/db";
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
