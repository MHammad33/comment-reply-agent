import { isValidObjectId } from "mongoose";
import { connectDb } from "@/lib/db";
import { Comment, Post, Reply } from "@/models";

// The sandbox: the seeded "fake" posts, shown as a public social post where a
// visitor plays the customer. Replies appear here once they are posted.

export type SandboxPostTab = { id: string; title: string };

export type SandboxComment = {
  id: string;
  authorName: string;
  text: string;
  createdAt: string;
  // Only once posted: as on a real platform, nothing shows before that.
  reply: { text: string; at: string } | null;
};

export type SandboxThread = { post: SandboxPostTab; comments: SandboxComment[] };

// The grinder post first (the seed's first post), then the others.
export async function listSandboxPosts(): Promise<SandboxPostTab[]> {
  await connectDb();
  const posts = await Post.find({ platform: "fake" }, { title: 1 }).sort({ externalId: 1 }).lean();
  return posts.map((p) => ({ id: String(p._id), title: p.title }));
}

// Null when the id is not a sandbox post.
export async function getSandboxThread(postId: string): Promise<SandboxThread | null> {
  if (!isValidObjectId(postId)) return null;
  await connectDb();
  const post = await Post.findOne({ _id: postId, platform: "fake" }, { title: 1 }).lean();
  if (!post) return null;

  const comments = await Comment.find({ postId: post._id }, { authorName: 1, text: 1, createdAt: 1 })
    .sort({ createdAt: -1, _id: -1 })
    .lean();
  const replies = await Reply.find(
    { commentId: { $in: comments.map((c) => c._id) }, "post.state": "posted" },
    { commentId: 1, finalText: 1, "post.at": 1 },
  ).lean();
  const replyByComment = new Map(replies.map((r) => [String(r.commentId), r]));

  return {
    post: { id: String(post._id), title: post.title },
    comments: comments.map((c) => {
      const r = replyByComment.get(String(c._id));
      return {
        id: String(c._id),
        authorName: c.authorName,
        text: c.text,
        createdAt: c.createdAt.toISOString(),
        reply: r?.finalText && r.post?.at ? { text: r.finalText, at: r.post.at.toISOString() } : null,
      };
    }),
  };
}
