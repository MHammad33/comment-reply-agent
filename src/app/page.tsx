import { Suspense } from "react";
import { connection } from "next/server";
import { listComments, type CommentListItem } from "@/lib/comments";
import { appBaseUrl } from "@/lib/links";
import {
  buildInbox,
  cleanDraftIds,
  collapsedLabel,
  moreLabel,
  postTitleChanges,
  shownAtFirst,
  showsLabelBadge,
  summaryParts,
  type InboxSection,
} from "@/lib/inbox";
import { ApproveAll } from "./ApproveAll";
import { InboxKeys } from "./InboxKeys";
import { ReviewItem } from "./ReviewItem";
import { AppHeader } from "./ui/AppHeader";
import { errInfo, logger } from "@/lib/log";

export default function Home() {
  return (
    <>
    <AppHeader current="/" />
    <main className="mx-auto w-full max-w-3xl px-6 py-8">
      <h1 className="text-2xl font-semibold tracking-tight">Inbox</h1>
      <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm text-muted">Review AI drafted replies for Brewline</p>
        <a href="/sandbox" target="_blank" className="text-sm font-medium underline underline-offset-2">
          Comment as a customer on the sandbox post ↗
        </a>
      </div>
      <Suspense fallback={<p className="mt-6 text-sm text-muted">Loading comments...</p>}>
        <CommentList />
      </Suspense>
    </main>
    </>
  );
}

async function CommentList() {
  // Fresh data on every request: never prerender this at build time.
  await connection();

  let comments: CommentListItem[];
  const now = new Date();
  try {
    comments = await listComments(now);
  } catch (err) {
    logger.error({ event: "page.error", page: "/", err: errInfo(err) }, "Failed to load comments");
    return (
      <p className="mt-6 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
        Could not load comments. Is MongoDB running? Check MONGODB_URI in .env.local.
      </p>
    );
  }

  if (comments.length === 0) {
    return <p className="mt-6 text-sm text-muted">No comments yet. Run npm run seed.</p>;
  }

  // Buyers first, then complaints, questions, other; longest waiting first.
  const { summary, sections } = buildInbox(comments, now);
  const [headline, ...rest] = summaryParts(summary);
  const linkBase = appBaseUrl();

  return (
    <>
      <p
        className={`mt-6 rounded-xl border px-4 py-3 text-sm ${
          summary.buyers
            ? "border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-100"
            : "border-border bg-surface"
        }`}
        data-testid="inbox-summary"
      >
        <span className="font-semibold">{headline}</span>
        {rest.map((part) => (
          <span key={part} className={summary.buyers ? "" : "text-muted"}>
            {" "}
            · {part}
          </span>
        ))}
      </p>
      <InboxKeys />
      {!sections.some((s) => OPEN_WORK.has(s.id)) && (
        <div className="mt-8 rounded-xl border border-border bg-surface px-4 py-10 text-center" data-testid="caught-up">
          <p className="font-medium">All caught up</p>
          <p className="mt-1 text-sm text-muted">New comments show up here as they arrive, with a reply already drafted.</p>
        </div>
      )}
      {sections.map((s) => (
        <Section key={s.id} section={s} linkBase={linkBase} />
      ))}
    </>
  );
}

// Sections that still need a person. With none, the inbox says so.
const OPEN_WORK = new Set(["buyers", "complaints", "questions", "other", "drafting"]);

function Section({ section, linkBase }: { section: InboxSection<CommentListItem>; linkBase: string }) {
  const showPost = postTitleChanges(section.items.map((c) => c.postTitle));
  const showLabel = showsLabelBadge(section.id);

  const card = (c: CommentListItem, i: number) => (
    <ReviewItem key={c.id} comment={c} linkBase={linkBase} showLabel={showLabel} showPost={showPost[i]} />
  );
  // Collapsed sections open in full; open ones show the first few, the rest behind "Show N more".
  const first = section.collapsed ? section.items.length : shownAtFirst(section.id, section.items.length);
  const hidden = section.items.length - first;
  // Only rows on screen: a reply nobody has read is never approved in bulk.
  const clean = section.collapsed ? [] : cleanDraftIds(section.items.slice(0, first));
  // One panel per section, rows split by thin lines: no card inside a card.
  const list = (
    <div className="mt-3 overflow-hidden rounded-xl border border-border bg-surface">
      <ul className="divide-y divide-border">{section.items.slice(0, first).map(card)}</ul>
      {hidden > 0 && (
        <details className="group/more border-t border-border">
          <summary className="cursor-pointer select-none list-none px-4 py-2.5 text-sm font-medium text-muted hover:bg-zinc-50 hover:text-foreground group-open/more:hidden dark:hover:bg-zinc-800/40">
            {moreLabel(section.id, hidden)}
          </summary>
          <ul className="divide-y divide-border">{section.items.slice(first).map((c, i) => card(c, first + i))}</ul>
        </details>
      )}
    </div>
  );
  // Spam and Done stay closed until asked for. <details> needs no client state.
  if (section.collapsed) {
    return (
      <details className="group mt-8" id={section.id}>
        <summary className="cursor-pointer select-none text-sm font-medium text-muted hover:text-foreground">
          {collapsedLabel(section.id, section.items.length)}
        </summary>
        {list}
      </details>
    );
  }
  return (
    <section className="mt-8" id={section.id} aria-label={section.title}>
      <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted">
        {section.title}
        <span className="rounded-full bg-zinc-200/70 px-2 py-0.5 text-xs font-medium normal-case tracking-normal text-foreground dark:bg-zinc-800">
          {section.items.length}
        </span>
        {clean.length >= 2 && <ApproveAll replyIds={clean} />}
      </h2>
      {list}
    </section>
  );
}
