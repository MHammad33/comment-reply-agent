import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { getSandboxThread, listSandboxPosts, type SandboxComment } from "@/lib/sandbox";
import { appBaseUrl } from "@/lib/links";
import { getBrandName } from "@/lib/brand";
import { AppIcon } from "../../ui/AppIcon";
import { LiveUpdates } from "../../LiveUpdates";
import { Avatar } from "../../ui/Avatar";
import { ReplyText } from "../../ui/ReplyText";
import { TimeAgo } from "../../ui/TimeAgo";
import { SandboxCommentForm } from "./SandboxCommentForm";

export const metadata: Metadata = {
  title: "Sandbox post · Comment Reply Agent",
  description: "Play the customer: comment on a demo post and watch the AI-drafted reply arrive.",
};

// Public. Looks like a post on a social network, not like our app.
export default function SandboxPostPage({ params }: PageProps<"/sandbox/[postId]">) {
  return (
    <div className="min-h-full flex-1 bg-zinc-100 dark:bg-zinc-950">
      <div className="border-b border-amber-300/60 bg-amber-50 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
        <div className="mx-auto flex w-full max-w-2xl flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-xs">
          <span className="font-semibold tracking-wide">SANDBOX</span>
          <span>A demo post, not a real network. Comment as a customer; the team answers from their inbox.</span>
          <Link href="/?source=sandbox" target="_blank" className="ml-auto underline underline-offset-2">
            Open the inbox ↗
          </Link>
        </div>
      </div>
      <main className="mx-auto w-full max-w-2xl px-4 py-6">
        <Suspense fallback={<p className="text-sm text-muted">Loading post...</p>}>
          {params.then(({ postId }) => (
            <Thread postId={postId} />
          ))}
        </Suspense>
      </main>
    </div>
  );
}

async function Thread({ postId }: { postId: string }) {
  await connection();
  const [thread, tabs, brandName] = await Promise.all([getSandboxThread(postId), listSandboxPosts(), getBrandName()]);
  if (!thread) notFound();
  const linkBase = appBaseUrl();
  const answered = thread.comments.filter((c) => c.reply).length;

  return (
    <>
      {tabs.length > 1 && (
        <nav className="mb-4 flex flex-wrap gap-2 text-sm" aria-label="Sandbox posts">
          {tabs.map((t) => (
            <Link
              key={t.id}
              href={`/sandbox/${t.id}`}
              aria-current={t.id === thread.post.id ? "page" : undefined}
              className={`rounded-full border px-3 py-1 ${
                t.id === thread.post.id
                  ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
                  : "border-border bg-surface text-muted hover:text-foreground"
              }`}
            >
              {t.title}
            </Link>
          ))}
        </nav>
      )}

      <article className="overflow-hidden rounded-2xl border border-border bg-surface shadow-sm">
        <header className="flex items-center gap-3 p-4">
          <AppIcon className="h-10 w-10 shrink-0" />
          <div className="leading-tight">
            <div className="font-semibold">{brandName}</div>
            <div className="text-xs text-muted">Sponsored · AI replies for brand comments</div>
          </div>
          <span className="ml-auto">
            <LiveUpdates />
          </span>
        </header>
        <div className="flex aspect-[16/7] items-end bg-gradient-to-br from-blue-700 via-blue-600 to-sky-500 p-6">
          <h1 className="max-w-md text-2xl font-semibold leading-tight text-white drop-shadow-sm sm:text-3xl">{thread.post.title}</h1>
        </div>
        <div className="border-b border-border px-4 py-2 text-xs text-muted">
          {thread.comments.length} comments · {answered} answered by {brandName}
        </div>

        <div className="p-4">
          <SandboxCommentForm postId={thread.post.id} />
        </div>

        <ul className="divide-y divide-border">
          {thread.comments.map((c) => (
            <CommentRow key={c.id} comment={c} linkBase={linkBase} brandName={brandName} />
          ))}
        </ul>
      </article>
    </>
  );
}

function CommentRow({ comment, linkBase, brandName }: { comment: SandboxComment; linkBase: string; brandName: string }) {
  return (
    <li id={`c-${comment.id}`} className="scroll-mt-6 px-4 py-3 target:bg-blue-50 dark:target:bg-blue-500/10">
      <div className="flex gap-3">
        <Avatar name={comment.authorName} />
        <div className="min-w-0 flex-1">
          <div className="text-sm">
            <span className="font-semibold">{comment.authorName}</span>{" "}
            <TimeAgo iso={comment.createdAt} className="text-xs text-muted" />
          </div>
          <p className="mt-0.5 whitespace-pre-line break-words">{comment.text}</p>

          {comment.reply && (
            <div className="mt-3 flex gap-3" data-testid="sandbox-reply">
              <AppIcon className="h-7 w-7 shrink-0" />
              <div className="min-w-0 flex-1 rounded-2xl bg-zinc-100 px-3 py-2 dark:bg-zinc-800">
                <div className="text-sm">
                  <span className="font-semibold">{brandName}</span>{" "}
                  <span className="rounded bg-blue-600/10 px-1 text-[10px] font-medium uppercase tracking-wide text-blue-700 dark:bg-sky-300/10 dark:text-sky-300">
                    Creator
                  </span>{" "}
                  <TimeAgo iso={comment.reply.at} className="text-xs text-muted" />
                </div>
                <p className="mt-0.5 whitespace-pre-line break-words text-sm">
                  <ReplyText text={comment.reply.text} linkBase={linkBase} clickable />
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </li>
  );
}
