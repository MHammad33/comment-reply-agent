import { Suspense } from "react";
import { connection } from "next/server";
import { listComments, type CommentListItem } from "@/lib/comments";
import { appBaseUrl } from "@/lib/links";
import { buildInbox, collapsedLabel, summaryParts, type InboxSection } from "@/lib/inbox";
import { ReviewItem } from "./ReviewItem";
import { AppHeader } from "./ui/AppHeader";
import { CARD } from "./ui/Card";
import { errInfo, logger } from "@/lib/log";

export default function Home() {
  return (
    <>
    <AppHeader current="/" />
    <main className="mx-auto w-full max-w-3xl px-6 pt-10 pb-16">
      <h1 className="text-[34px] font-bold leading-tight tracking-tight">Inbox</h1>
      <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[15px] text-muted">Review AI drafted replies for Brewline</p>
        <a href="/sandbox" target="_blank" className="text-[15px] font-medium text-accent-text hover:underline">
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
      <p className="mt-6 rounded-xl bg-red-500/10 p-4 text-sm text-danger">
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
        className={`mt-6 rounded-2xl px-5 py-4 text-[15px] ${
          summary.buyers
            ? "bg-emerald-500/12 text-emerald-950 dark:text-emerald-100"
            : CARD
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
      <details className="group mt-10" id={section.id}>
        <summary className="cursor-pointer select-none text-[15px] font-medium text-accent-text hover:underline">
          {collapsedLabel(section.id, section.items.length)}
        </summary>
        {list}
      </details>
    );
  }
  return (
    <section className="mt-10" id={section.id} aria-label={section.title}>
      <h2 className="flex items-baseline gap-2 text-xl font-semibold tracking-tight">
        {section.title}
        <span className="text-[15px] font-normal tabular-nums text-muted">
          {section.items.length}
        </span>
      </h2>
      {list}
    </section>
  );
}
