import { isValidObjectId } from "mongoose";
import { connectDb } from "@/lib/db";
import { Click, Comment, Link, Reply, type Label } from "@/models";
import type { PostState, ReplyStatus } from "@/models/constants";

// The walkthrough (src/app/ui/Tour.tsx) follows the visitor's own YouTube
// comment through the loop: drafted, approved, posted on YouTube, clicked.
// Each step moves on from this, so the tour shows what really happened.

export type TourComment = {
  id: string;
  authorName: string;
  text: string;
  // "new" until the AI has labeled it and drafted a reply.
  status: "new" | "drafted" | "approved" | "rejected";
  label: Label | null;
  reply: null | { status: ReplyStatus; postState: PostState | null; url: string | null };
  // A person (not a link preview bot) opened the reply's tracked link.
  clicked: boolean;
};

// Null when the id is not a YouTube comment.
export async function getTourComment(commentId: string): Promise<TourComment | null> {
  if (!isValidObjectId(commentId)) return null;
  await connectDb();
  const comment = await Comment.findOne(
    { _id: commentId, platform: "youtube" },
    { authorName: 1, text: 1, status: 1, label: 1 },
  ).lean();
  if (!comment) return null;
  const [reply, link] = await Promise.all([
    Reply.findOne({ commentId: comment._id }, { status: 1, "post.state": 1, "post.url": 1 }).lean(),
    Link.findOne({ commentId: comment._id }, { _id: 1 }).lean(),
  ]);
  const clicked = link ? (await Click.exists({ linkId: link._id, isBot: false })) !== null : false;
  return {
    id: String(comment._id),
    authorName: comment.authorName,
    text: comment.text,
    status: comment.status,
    label: comment.label ?? null,
    reply: reply ? { status: reply.status, postState: reply.post?.state ?? null, url: reply.post?.url ?? null } : null,
    clicked,
  };
}
