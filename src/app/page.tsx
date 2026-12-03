import { Suspense } from "react";
import { connection } from "next/server";
import { listComments, listPostOptions, type CommentListItem } from "@/lib/comments";
import { appBaseUrl } from "@/lib/links";
import { ReviewItem } from "./ReviewItem";
import { LiveUpdates } from "./LiveUpdates";
import { AddCommentForm } from "./AddCommentForm";
import { Nav } from "./Nav";
import { errInfo, logger } from "@/lib/log";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-10">
      <div className="flex items-baseline justify-between">
        <h1 className="text-2xl font-semibold">Comment Reply Agent</h1>
        <Nav current="/" />
      </div>
      <div className="mt-1 flex items-center justify-between">
        <p className="text-sm text-zinc-500">Review AI drafted replies for Brewline</p>
        <LiveUpdates />
      </div>
      <Suspense fallback={<p className="mt-6 text-sm text-zinc-500">Loading comments...</p>}>
        <CommentList />
      </Suspense>
    </main>
  );
}

async function CommentList() {
  // Fresh data on every request: never prerender this at build time.
  await connection();

  let comments: CommentListItem[];
  let posts: { id: string; title: string }[];
  try {
    [comments, posts] = await Promise.all([listComments(), listPostOptions()]);
  } catch (err) {
    logger.error({ event: "page.error", page: "/", err: errInfo(err) }, "Failed to load comments");
    return (
      <p className="mt-6 rounded border border-red-300 bg-red-50 p-3 text-sm text-red-700">
        Could not load comments. Is MongoDB running? Check MONGODB_URI in .env.local.
      </p>
    );
  }

  if (comments.length === 0) {
    return <p className="mt-6 text-sm text-zinc-500">No comments yet. Run npm run seed.</p>;
  }

  const count = (s: string) => comments.filter((c) => c.status === s).length;

  return (
    <>
      {posts.length > 0 && <AddCommentForm posts={posts} />}
      <p className="mt-6 text-sm">
        <span className="font-medium">{comments.length}</span> comments: {count("new")} new, {count("drafted")} to
        review, {count("approved")} approved, {count("rejected")} rejected
      </p>
      <ul className="mt-3 space-y-3">
        {comments.map((c) => (
          <ReviewItem key={c.id} comment={c} linkBase={appBaseUrl()} />
        ))}
      </ul>
    </>
  );
}
