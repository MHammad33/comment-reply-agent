import { Suspense } from "react";
import { connection } from "next/server";
import { listComments, listPostOptions, type CommentListItem } from "@/lib/comments";
import { appBaseUrl } from "@/lib/links";
import { buildInbox, collapsedLabel, summaryParts, type InboxSection } from "@/lib/inbox";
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
  const now = new Date();
  try {
    [comments, posts] = await Promise.all([listComments(now), listPostOptions()]);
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

  // Buyers first, then complaints, questions, other; longest waiting first.
  const { summary, sections } = buildInbox(comments, now);
  const [headline, ...rest] = summaryParts(summary);
  const linkBase = appBaseUrl();

  return (
    <>
      {posts.length > 0 && <AddCommentForm posts={posts} />}
      <p className="mt-6 text-sm" data-testid="inbox-summary">
        <span className="font-semibold">{headline}</span>
        {rest.map((part) => (
          <span key={part}> · {part}</span>
        ))}
      </p>
      {sections.map((s) => (
        <Section key={s.id} section={s} linkBase={linkBase} />
      ))}
    </>
  );
}

function Section({ section, linkBase }: { section: InboxSection<CommentListItem>; linkBase: string }) {
  const list = (
    <ul className="mt-3 space-y-3">
      {section.items.map((c) => (
        <ReviewItem key={c.id} comment={c} linkBase={linkBase} />
      ))}
    </ul>
  );
  // Spam and Done stay closed until asked for. <details> needs no client state.
  if (section.collapsed) {
    return (
      <details className="mt-6" id={section.id}>
        <summary className="cursor-pointer text-sm text-zinc-500">{collapsedLabel(section.id, section.items.length)}</summary>
        {list}
      </details>
    );
  }
  return (
    <section className="mt-6" id={section.id} aria-label={section.title}>
      <h2 className="text-sm font-semibold">
        {section.title} <span className="font-normal text-zinc-500">({section.items.length})</span>
      </h2>
      {list}
    </section>
  );
}
