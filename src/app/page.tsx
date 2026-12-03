import { Suspense } from "react";
import { connection } from "next/server";
import { listComments, type CommentListItem } from "@/lib/comments";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-5xl px-6 py-10">
      <h1 className="text-2xl font-semibold">Comment Reply Agent</h1>
      <p className="mt-1 text-sm text-zinc-500">Incoming comments for Brewline</p>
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

  return (
    <>
      <p className="mt-6 text-sm">
        <span className="font-medium">{comments.length}</span> comments
      </p>
      <table className="mt-3 w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-zinc-300 text-zinc-500">
            <th className="py-2 pr-4 font-medium">Author</th>
            <th className="py-2 pr-4 font-medium">Comment</th>
            <th className="py-2 pr-4 font-medium">Post</th>
            <th className="py-2 pr-4 font-medium">Platform</th>
            <th className="py-2 pr-4 font-medium">Status</th>
            <th className="py-2 font-medium">Published</th>
          </tr>
        </thead>
        <tbody>
          {comments.map((c) => (
            <tr key={c.id} className="border-b border-zinc-200 align-top">
              <td className="py-2 pr-4 whitespace-nowrap">{c.authorName}</td>
              <td className="py-2 pr-4">{c.text}</td>
              <td className="py-2 pr-4 text-zinc-600">{c.postTitle}</td>
              <td className="py-2 pr-4">{c.platform}</td>
              <td className="py-2 pr-4">{c.status}</td>
              <td className="py-2 whitespace-nowrap text-zinc-600">
                <time dateTime={c.publishedAt}>
                  {new Date(c.publishedAt).toISOString().slice(0, 16).replace("T", " ")}
                </time>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
