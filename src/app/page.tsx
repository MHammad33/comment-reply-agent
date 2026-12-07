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
import { CARD } from "./ui/Card";
import { errInfo, logger } from "@/lib/log";
import { claimedCommentId, isOwnerRequest } from "@/lib/http";
import { needsOwner } from "@/lib/owner";
import { getBrandName } from "@/lib/brand";
import { SOURCE_PLATFORM, pickSource, type Source } from "@/lib/source";
import { youTubeStatus } from "@/lib/youtube/connection";
import { SourceTabs } from "./ui/SourceTabs";
import { TourLink } from "./ui/Tour";
import { CheckNow } from "./ui/CheckNow";

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <>
    <AppHeader current="/" />
    <main className="mx-auto w-full max-w-3xl px-4 pt-8 pb-16 sm:px-6 sm:pt-10">
      <h1 className="text-[28px] font-bold sm:text-[34px] leading-tight tracking-tight">Inbox</h1>
      <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[15px] text-muted">Review AI drafted replies before they go out</p>
        <a href="/sandbox" target="_blank" className="text-[15px] font-medium text-accent-text hover:underline">
          Comment as a customer on the sandbox post ↗
        </a>
      </div>
      <Suspense fallback={<p className="mt-6 text-sm text-muted">Loading comments...</p>}>
        <CommentList searchParams={searchParams} />
      </Suspense>
    </main>
    </>
  );
}

async function CommentList({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  // Fresh data on every request: never prerender this at build time.
  await connection();

  let comments: CommentListItem[];
  let owner: boolean;
  let claimed: string | null;
  let brandName: string;
  let source: Source;
  let youtubeConnected: boolean;
  const now = new Date();
  try {
    const [params, youtube] = await Promise.all([searchParams, youTubeStatus()]);
    youtubeConnected = youtube.connected !== null;
    source = pickSource(params.source, youtubeConnected);
    [comments, owner, brandName, claimed] = await Promise.all([
      listComments(now, { platform: SOURCE_PLATFORM[source] }),
      isOwnerRequest(),
      getBrandName(),
      claimedCommentId(),
    ]);
  } catch (err) {
    logger.error({ event: "page.error", page: "/", err: errInfo(err) }, "Failed to load comments");
    return (
      <p className="mt-6 rounded-xl bg-red-500/10 p-4 text-sm text-danger">
        Could not load comments. Is MongoDB running? Check MONGODB_URI in .env.local.
      </p>
    );
  }

  // Visitors can replay the walkthrough (src/app/ui/Tour.tsx); the owner has no tour.
  const tabs = (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <SourceTabs current={source} path="/" />
      <div className="flex flex-wrap items-center gap-4">
        {source === "youtube" && youtubeConnected && <CheckNow />}
        {!owner && <TourLink />}
      </div>
    </div>
  );
  if (comments.length === 0) {
    return (
      <>
        {tabs}
        <div className={`mt-6 ${CARD} px-6 py-12 text-center`} data-testid="no-comments">
          <p className="text-xl font-semibold tracking-tight">
            {source === "youtube" ? (youtubeConnected ? "No YouTube comments yet" : "YouTube isn't connected") : "No sandbox comments yet"}
          </p>
          <p className="mt-1 text-[15px] text-muted">
            {source === "youtube"
              ? youtubeConnected
                ? "New comments on the channel's videos show up here within about a minute, with a reply already drafted."
                : "The channel owner connects it in Settings. Meanwhile, try the full loop on the sandbox post."
              : "Comment on the sandbox post as a customer and it shows up here with a drafted reply."}
          </p>
        </div>
      </>
    );
  }

  // Buyers first, then complaints, questions, other; longest waiting first.
  const { summary, sections } = buildInbox(comments, now);
  const [headline, ...rest] = summaryParts(summary);
  const linkBase = appBaseUrl();

  return (
    <>
      {tabs}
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
      <InboxKeys />
      {!sections.some((s) => OPEN_WORK.has(s.id)) && (
        <div className={`mt-8 ${CARD} px-6 py-12 text-center`} data-testid="caught-up">
          <p className="text-xl font-semibold tracking-tight">All caught up</p>
          <p className="mt-1 text-[15px] text-muted">New comments show up here as they arrive, with a reply already drafted.</p>
        </div>
      )}
      {sections.map((s) => (
        <Section key={s.id} section={s} linkBase={linkBase} owner={owner} claimed={claimed} brandName={brandName} />
      ))}
    </>
  );
}

// Sections that still need a person. With none, the inbox says so.
const OPEN_WORK = new Set(["buyers", "complaints", "questions", "other", "drafting"]);

// owner: signed in as the channel owner. Visitors can read YouTube comments
// and drafts but not decide them (src/lib/owner.ts).
function Section({
  section,
  linkBase,
  owner,
  claimed,
  brandName,
}: {
  section: InboxSection<CommentListItem>;
  linkBase: string;
  owner: boolean;
  // The visitor's own YouTube comment from the tour: Approve, Reject, Regenerate.
  claimed: string | null;
  brandName: string;
}) {
  const showPost = postTitleChanges(section.items.map((c) => c.postTitle));
  const showLabel = showsLabelBadge(section.id);

  const card = (c: CommentListItem, i: number) => (
    <ReviewItem
      key={c.id}
      comment={c}
      linkBase={linkBase}
      showLabel={showLabel}
      showPost={showPost[i]}
      ownerOnly={!owner && needsOwner(c.platform) && c.id !== claimed}
      ownComment={!owner && c.id === claimed}
      brandName={brandName}
    />
  );
  // Collapsed sections open in full; open ones show the first few, the rest behind "Show N more".
  const first = section.collapsed ? section.items.length : shownAtFirst(section.id, section.items.length);
  const hidden = section.items.length - first;
  // Only rows on screen: a reply nobody has read is never approved in bulk.
  const clean = section.collapsed ? [] : cleanDraftIds(section.items.slice(0, first).filter((c) => owner || !needsOwner(c.platform)));
  // One panel per section, rows split by thin lines: no card inside a card.
  const list = (
    <div className={`mt-3 overflow-hidden ${CARD}`}>
      <ul className="divide-y divide-border/70">{section.items.slice(0, first).map(card)}</ul>
      {hidden > 0 && (
        <details className="group/more border-t border-border/70">
          <summary className="cursor-pointer select-none list-none px-5 py-3 text-[15px] font-medium text-accent-text hover:bg-fill group-open/more:hidden">
            {moreLabel(section.id, hidden)}
          </summary>
          <ul className="divide-y divide-border/70">{section.items.slice(first).map((c, i) => card(c, first + i))}</ul>
        </details>
      )}
    </div>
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
        {clean.length >= 2 && <ApproveAll replyIds={clean} />}
      </h2>
      {list}
    </section>
  );
}
