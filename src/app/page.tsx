import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { listComments, type CommentListItem } from "@/lib/comments";
import { ReviewItem } from "./ReviewItem";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-10">
      <div className="flex items-baseline justify-between">
        <h1 className="text-2xl font-semibold">Comment Reply Agent</h1>
        <Link href="/settings" className="text-sm underline">
          Settings
        </Link>
      </div>
      <p className="mt-1 text-sm text-zinc-500">Review AI drafted replies for Brewline</p>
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
  try {
    comments = await listComments();
  } catch (err) {
    console.error("Failed to load comments", err);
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
      <p className="mt-6 text-sm">
        <span className="font-medium">{comments.length}</span> comments: {count("new")} new, {count("drafted")} to
        review, {count("approved")} approved, {count("rejected")} rejected
      </p>
      <ul className="mt-3 space-y-3">
        {comments.map((c) => (
          <ReviewItem key={c.id} comment={c} />
        ))}
      </ul>
    </>
  );
}
