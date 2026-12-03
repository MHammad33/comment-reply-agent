import { connectDb } from "@/lib/db";
import { Comment, Post, type CommentStatus, type Label, type Platform } from "@/models";

export type CommentListItem = {
  id: string;
  postId: string;
  postTitle: string;
  platform: Platform;
  authorName: string;
  text: string;
  status: CommentStatus;
  label: Label | null;
  publishedAt: string;
};

// Newest first. Loads everything: fine for tens of comments.
// At 10x, switch to cursor pagination on (postId, publishedAt).
export async function listComments(): Promise<CommentListItem[]> {
  await connectDb();

  const [comments, posts] = await Promise.all([
    Comment.find().sort({ publishedAt: -1 }).lean(),
    Post.find({}, { title: 1 }).lean(),
  ]);
  const titleById = new Map(posts.map((p) => [String(p._id), p.title]));

  return comments.map((c) => ({
    id: String(c._id),
    postId: String(c.postId),
    postTitle: titleById.get(String(c.postId)) ?? "(unknown post)",
    platform: c.platform,
    authorName: c.authorName,
    text: c.text,
    status: c.status,
    label: (c.label ?? null) as Label | null,
    publishedAt: c.publishedAt.toISOString(),
  }));
}
