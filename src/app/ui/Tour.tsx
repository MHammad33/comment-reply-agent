"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { DemoVideo } from "@/lib/demoVideo";
import type { TourComment } from "@/lib/tour";
import type { TourCandidate } from "@/lib/tourClaim";
import { LABEL_DISPLAY } from "@/lib/labels";
import { Button } from "./Button";
import { CheckNow } from "./CheckNow";

// The spotlight walkthrough for visitors, on real YouTube. The page dims
// except one real element, and a bubble beside it says what it is and what to
// do. The visitor comments on the channel's video, says which new comment in
// the inbox is theirs, then approves the AI's reply to it, and the reply
// posts on YouTube under their comment (src/lib/tourClaim.ts keeps that to
// their own comment, draft as written). Steps that wait on something real
// (the comment arriving, the draft, approving, posting) move on by
// themselves from GET /api/tour. The owner never sees it.

type TourData = {
  owner: boolean;
  connected: boolean;
  video: DemoVideo | null;
  comment: TourComment | null;
  candidates: TourCandidate[];
  lastCheckAt: string | null;
};

type Saved = {
  // paused: minimized to the "Continue the tour" pill (the bubble's ✕).
  status: "new" | "active" | "paused" | "skipped" | "done";
  step: number;
  // When the visitor went to comment: only comments arriving after it are offered.
  since: string | null;
  // New comments the visitor said are not theirs.
  skip: string[];
};
const KEY = "tour.v3";
const FRESH: Saved = { status: "new", step: 0, since: null, skip: [] };
const POLL_MS = 3000;
// Margin for the visitor's clock, and for commenting just before clicking.
const SINCE_MARGIN_MS = 2 * 60_000;
// Fired by "Take the tour" links.
export const TOUR_START = "tour:start";

const S = { welcome: 0, comment: 1, confirm: 2, arrived: 3, draft: 4, approve: 5, reject: 6, regen: 7, posted: 8, toReport: 9, report: 10, finale: 11 } as const;
const COUNTED = 10; // "Step n of 10" (comment .. report)
const INBOX = "/?source=youtube";
const REPORT = "/report?source=youtube";

function load(): Saved {
  try {
    return { ...FRESH, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return FRESH;
  }
}

const isApproved = (c: TourComment | null) => c?.reply?.status === "approved" || c?.reply?.status === "edited";
const isDrafted = (c: TourComment | null) => !!c?.reply && c.status !== "new";

export function Tour() {
  const pathname = usePathname();
  const router = useRouter();
  const [saved, setSaved] = useState<Saved>(() => (typeof window === "undefined" ? FRESH : load()));
  const [data, setData] = useState<TourData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = useCallback((patch: Partial<Saved>) => {
    setSaved((prev) => {
      const next = { ...prev, ...patch };
      localStorage.setItem(KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const refresh = useCallback(async () => {
    const q = new URLSearchParams();
    if (saved.since) q.set("since", saved.since);
    if (saved.skip.length) q.set("skip", saved.skip.join(","));
    const res = await fetch(`/api/tour?${q}`, { cache: "no-store" }).catch(() => null);
    if (!res?.ok) return;
    const d: TourData = await res.json();
    setData(d);
    if (saved.status !== "active") return;
    // Move on when the server shows it happened.
    if (saved.step === S.comment && d.candidates.length) save({ step: S.confirm });
    else if (saved.step === S.confirm && !d.comment && !d.candidates.length) save({ step: S.comment });
    // The visitor clicked Report themselves.
    if (saved.step === S.toReport && window.location.pathname.startsWith("/report")) save({ step: S.report });
    // Approving or rejecting while the buttons are being explained counts too.
    else if (saved.step >= S.approve && saved.step <= S.regen && isApproved(d.comment)) save({ step: S.posted });
  }, [saved, save]);

  // On start, on each page and after each step. A timer, so quick changes load once.
  useEffect(() => {
    const t = setTimeout(() => void refresh(), 50);
    return () => clearTimeout(t);
  }, [pathname, refresh]);

  // Steps that wait on something real check every few seconds.
  const waiting = saved.status === "active" && saved.step >= S.comment && saved.step <= S.posted;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => document.visibilityState === "visible" && void refresh(), POLL_MS);
    return () => clearInterval(t);
  }, [waiting, refresh]);

  useEffect(() => {
    const start = () => save({ ...FRESH, status: "active", step: S.welcome });
    window.addEventListener(TOUR_START, start);
    return () => window.removeEventListener(TOUR_START, start);
  }, [save]);

  const step = saved.step;
  const c = data?.comment ?? null;
  const candidate = data?.candidates[0] ?? null;
  const rect = useTargetRect(targetFor(step, c?.id ?? null, candidate?.id ?? null));

  if (!data || data.owner || !data.connected || pathname.startsWith("/r/")) return null;
  if (saved.status === "skipped" || saved.status === "done") return null;

  const skip = () => save({ status: "skipped" });
  const pause = () => save({ status: "paused" });
  const go = (nextStep: number, href?: string) => {
    setError(null);
    save({ status: "active", step: nextStep });
    if (href) router.push(href);
  };
  // Always from step 1: forget the comment picked on an earlier run.
  const startCommenting = async () => {
    await fetch("/api/tour/claim", { method: "DELETE" }).catch(() => null);
    setData((d) => (d ? { ...d, comment: null, candidates: [] } : d));
    save({ status: "active", step: S.comment, since: new Date(Date.now() - SINCE_MARGIN_MS).toISOString(), skip: [] });
    router.push(INBOX);
    router.refresh();
  };

  async function claim(id: string) {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/tour/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ commentId: id }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const body = await res?.json().catch(() => ({}));
      return setError(body?.error ?? "Couldn't pick it. Try again.");
    }
    save({ step: S.arrived });
    // The inbox reads the claim to show Approve on this card.
    router.refresh();
    void refresh();
  }
  const notMine = (id: string) => save({ step: S.comment, skip: [...saved.skip, id] });

  if (saved.status === "new" || step === S.welcome) {
    return (
      <Centered onClose={skip}>
        <h2 className="text-xl font-semibold tracking-tight">Try it on real YouTube</h2>
        <p className="mt-2 text-[15px] text-muted">AI drafts replies to a brand&apos;s comments. A person approves before anything posts.</p>
        <p className="mt-2 text-[15px] text-muted">Comment on a real video, approve the reply, and see it on YouTube. 2 minutes.</p>
        <div className="mt-5 flex items-center justify-between gap-3">
          <button type="button" onClick={skip} className="text-[15px] text-muted hover:text-foreground">
            Skip
          </button>
          <Button variant="primary" onClick={() => void startCommenting()}>
            Start
          </Button>
        </div>
      </Centered>
    );
  }
  if (step === S.finale) {
    return (
      <Centered onClose={() => save({ status: "done" })}>
        <h2 className="text-xl font-semibold tracking-tight">That&apos;s the whole loop</h2>
        <p className="mt-2 text-[15px] text-muted">Comment in, AI draft, human approval, reply posted, clicks tracked.</p>
        <div className="mt-5 flex justify-end">
          <Button variant="primary" onClick={() => save({ status: "done" })}>
            Done
          </Button>
        </div>
      </Centered>
    );
  }

  // Each step happens on one page. Elsewhere, or when minimized, a pill
  // brings the visitor back. Only the pill's ✕ ends the tour.
  const onReport = pathname.startsWith("/report");
  // "Open the Report" works from any page: it waits for the visitor's click.
  const offPage = step === S.toReport ? false : (step === S.report) !== onReport || (step !== S.report && pathname !== "/");
  if (offPage || saved.status === "paused") {
    const href = step === S.report ? REPORT : c ? `${INBOX}#c-${c.id}` : INBOX;
    return (
      <div className="fixed right-4 bottom-4 z-50 flex items-center gap-1 rounded-full bg-accent py-1 pr-1 pl-4 text-white shadow-lg" data-testid="tour-pill">
        <button
          type="button"
          onClick={() => {
            save({ status: "active" });
            if (offPage) router.push(href);
          }}
          className="py-1.5 text-[15px] font-medium"
        >
          Continue the tour →
        </button>
        <button type="button" onClick={skip} aria-label="End the tour" className="rounded-full p-2 hover:bg-white/15">
          <Close />
        </button>
      </div>
    );
  }

  const label = c?.label ? LABEL_DISPLAY[c.label].name : null;
  // The card is on the YouTube tab; on another tab, offer to go to it.
  const findIt = !rect && c && step >= S.arrived && step <= S.posted && (
    <button type="button" className="mt-2 text-[15px] font-medium text-accent-text hover:underline" onClick={() => router.push(`${INBOX}#c-${c.id}`)}>
      Show me your comment
    </button>
  );

  // Rejected while the buttons are being explained: say so, then move on.
  const rejected = c?.reply?.status === "rejected" && (
    <Body title="Rejected" next={() => go(S.toReport)}>
      Nothing was posted.
    </Body>
  );
  let bubble: React.ReactNode = null;
  switch (step) {
    case S.comment:
      bubble = (
        <Body title="Comment on the video" waiting={<>Waiting for your comment{data.lastCheckAt && <CheckedAgo iso={data.lastCheckAt} />}</>}>
          Leave a comment as a customer, then come back. It shows up here in about a minute.
          {data.video && (
            <span className="mt-3 block">
              <span className="flex items-center gap-1">
                <a
                  href={data.video.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center rounded-full bg-accent px-4 text-[15px] font-medium whitespace-nowrap text-white hover:brightness-110 sm:min-h-9"
                >
                  Open the video ↗
                </a>
                <CheckNow quiet onDone={() => void refresh()} />
              </span>
            </span>
          )}
        </Body>
      );
      break;
    case S.confirm:
      bubble = candidate && (
        <Body title="Is this your comment?">
          <strong className="text-foreground">{candidate.authorName}</strong>: &ldquo;{candidate.text}&rdquo;
          <span className="mt-3 flex flex-wrap justify-end gap-2">
            <Button disabled={busy} onClick={() => notMine(candidate.id)}>
              Not mine
            </Button>
            <Button variant="primary" disabled={busy} onClick={() => void claim(candidate.id)}>
              Yes, it&apos;s mine
            </Button>
          </span>
        </Body>
      );
      break;
    case S.arrived:
      bubble = isDrafted(c) ? (
        <Body title="It's in the brand's inbox" next={() => go(S.draft)}>
          Now you&apos;re the brand. The AI labeled it <strong className="text-foreground">{label}</strong>.
          {findIt}
        </Body>
      ) : (
        <Body title="It's in the brand's inbox" waiting="Drafting">
          The AI is drafting a reply…
          {findIt}
        </Body>
      );
      break;
    case S.draft:
      bubble = (
        <Body title="The AI drafted a reply" next={() => go(S.approve)}>
          In the brand&apos;s voice. Nothing posts until a person approves.
          {findIt}
        </Body>
      );
      break;
    case S.approve:
      bubble = rejected || (
        <Body title="Approve" next={() => go(S.reject)} quiet>
          Posts the reply on YouTube under your comment. Try it, or click Next.
          {findIt}
        </Body>
      );
      break;
    case S.reject:
      bubble = rejected || (
        <Body title="Reject" next={() => go(S.regen)}>
          Drops the reply. Nothing is posted.
          {findIt}
        </Body>
      );
      break;
    case S.regen:
      bubble = rejected || (
        <Body title="Regenerate" next={() => go(S.toReport)}>
          Writes a new draft if this one isn&apos;t right.
          {findIt}
        </Body>
      );
      break;
    case S.posted:
      bubble =
        c?.reply?.postState === "posted" ? (
          <Body title="It's on YouTube" next={() => go(S.toReport)}>
            The reply is live under your comment. Its link is tracked.
            {c.reply.url && (
              <span className="mt-3 block">
                <a href={c.reply.url} target="_blank" rel="noopener noreferrer" className="font-medium text-accent-text hover:underline">
                  See it on YouTube ↗
                </a>
              </span>
            )}
          </Body>
        ) : c?.reply?.postState === "failed" || c?.reply?.postState === "not_postable" ? (
          <Body title="It couldn't be posted" next={() => go(S.toReport)}>
            YouTube refused it. The card says why.
          </Body>
        ) : (
          <Body title="Posting to YouTube" waiting="Posting">
            Sending it to YouTube…
            {findIt}
          </Body>
        );
      break;
    case S.toReport:
      bubble = (
        <Body title="Open the Report">
          Click <strong className="text-foreground">Report</strong> at the top{" "}
          <span className="sm:hidden">(in the menu)</span>.
        </Body>
      );
      break;
    case S.report:
      bubble = (
        <Body title="The Report" next={() => go(S.finale)} nextLabel="Finish">
          Replies sent, time to reply, and clicks. Yours is counted.
        </Body>
      );
      break;
  }

  return (
    <>
      {rect ? (
        <div
          aria-hidden
          className="pointer-events-none fixed z-40 rounded-xl ring-2 ring-accent transition-all duration-300"
          style={{ top: rect.top - 6, left: rect.left - 6, width: rect.width + 12, height: rect.height + 12, boxShadow: "0 0 0 9999px rgb(0 0 0 / 0.55)" }}
        />
      ) : (
        <div aria-hidden className="pointer-events-none fixed inset-0 z-40 bg-black/55" />
      )}
      <Bubble rect={rect} n={step} onClose={pause}>
        {bubble}
        {error && <p className="mt-2 text-[13px] text-danger">{error}</p>}
      </Bubble>
    </>
  );
}

// A link that starts the tour again. Shown to visitors on the inbox.
export function TourLink() {
  return (
    <button type="button" onClick={() => window.dispatchEvent(new Event(TOUR_START))} className="text-[15px] font-medium text-accent-text hover:underline">
      Take the tour
    </button>
  );
}

// The element a step points at, as selectors tried in order ("a || b").
// Null: nothing to point at (the bubble waits in the middle).
function targetFor(step: number, commentId: string | null, candidateId: string | null): string | null {
  const card = commentId ? `#c-${commentId}` : null;
  switch (step) {
    case S.confirm:
      return candidateId && `#c-${candidateId}`;
    case S.arrived:
    case S.posted:
      return card;
    case S.draft:
      return card && `${card} [data-tour=draft] || ${card}`;
    case S.regen:
      return card && `${card} [data-tour=regenerate] || ${card}`;
    case S.reject:
      return card && `${card} [data-tour=reject] || ${card}`;
    case S.approve:
      return card && `${card} [data-tour=approve] || ${card}`;
    case S.toReport:
      return 'nav[aria-label="Main"] a[href="/report"] || button[aria-controls="mobile-menu"]';
    case S.report:
      return "[data-tour=report]";
    default:
      return null;
  }
}

function Body({
  title,
  children,
  next,
  nextLabel = "Next",
  quiet,
  waiting,
}: {
  title: string;
  children: React.ReactNode;
  next?: () => void;
  nextLabel?: string;
  // A gray button, when the main action is on the page itself (Approve).
  quiet?: boolean;
  // Shown at the bottom with a pulsing dot while the step waits on something real.
  waiting?: React.ReactNode;
}) {
  return (
    <>
      <h2 className="flex items-center gap-2 text-[17px] font-semibold tracking-tight">
        {title}
      </h2>
      <div className="mt-1 text-[15px] leading-relaxed text-muted">{children}</div>
      {waiting && (
        <p className="mt-3 flex items-center gap-2 text-[13px] text-muted" role="status">
          <span className="relative flex h-2 w-2" aria-hidden>
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-60 motion-reduce:hidden" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-accent" />
          </span>
          <span>{waiting}</span>
        </p>
      )}
      {next && (
        <div className="mt-3 flex justify-end">
          <Button variant={quiet ? "secondary" : "primary"} onClick={next}>
            {nextLabel}
          </Button>
        </div>
      )}
    </>
  );
}

const BUBBLE_W = 340;

// Beside the element: below it when there's room, else above, and always
// fully on screen (an element still scrolling into view never pushes the
// buttons off the edge). On phones, a sheet at the bottom of the screen.
function Bubble({ rect, n, onClose, children }: { rect: DOMRect | null; n: number; onClose: () => void; children: React.ReactNode }) {
  const [height, setHeight] = useState(220);
  const measure = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const small = typeof window !== "undefined" && window.innerWidth < 640;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const visible = rect && rect.bottom > 0 && rect.top < vh;
  let style: React.CSSProperties = {};
  if (!small && rect && visible) {
    const left = Math.min(Math.max(12, rect.left), window.innerWidth - BUBBLE_W - 12);
    const below = rect.bottom + 18;
    const above = rect.top - 18 - height;
    const top = below + height <= vh - 12 ? below : above >= 12 ? above : vh - height - 12;
    style = { top: Math.max(12, top), left, width: BUBBLE_W };
  } else if (!small) {
    style = { top: Math.max(12, (vh - height) / 2), left: "50%", width: BUBBLE_W, transform: "translateX(-50%)" };
  }
  return (
    <div
      ref={measure}
      role="dialog"
      aria-label="Tour"
      className={`fixed z-50 max-h-[calc(100vh-24px)] overflow-y-auto rounded-2xl bg-surface p-4 shadow-2xl ring-1 ring-black/10 transition-[top,left] duration-300 dark:ring-white/10 ${small ? "inset-x-2 bottom-2" : ""}`}
      style={style}
      data-testid="tour"
    >
      <div className="mb-1 flex items-center justify-between">
        <span className="text-[13px] font-medium text-muted tabular-nums">
          Step {Math.min(n, COUNTED)} of {COUNTED}
        </span>
        <button type="button" onClick={onClose} className="-mr-1 rounded-full p-1.5 text-muted hover:bg-fill hover:text-foreground" aria-label="Minimize the tour">
          <Close />
        </button>
      </div>
      {children}
    </div>
  );
}

function Centered({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-2 sm:items-center sm:p-4" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal className="w-full max-w-md rounded-2xl bg-surface p-6 shadow-2xl" data-testid="tour-welcome">
        {children}
      </div>
    </div>
  );
}

// " · checked 8 s ago", ticking, so the wait shows it is working.
function CheckedAgo({ iso }: { iso: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  return <span className="tabular-nums"> · checked {s < 90 ? `${s} s` : `${Math.round(s / 60)} min`} ago</span>;
}

function Close() {
  return (
    <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M5 5l10 10M15 5L5 15" strokeLinecap="round" />
    </svg>
  );
}

// Where the target is on screen, kept current through scrolling, resizing and
// live updates. Scrolls it into view the first time it is found.
function useTargetRect(selector: string | null): DOMRect | null {
  const [rect, setRect] = useState<DOMRect | null>(null);
  const shown = useRef<string | null>(null);
  useEffect(() => {
    let frame = 0;
    let last = "";
    let lastScroll = 0;
    const tick = () => {
      const el = selector ? selector.split(" || ").reduce<Element | null>((found, sel) => found ?? document.querySelector(sel), null) : null;
      const r = el?.getBoundingClientRect() ?? null;
      const key = r ? `${r.top}|${r.left}|${r.width}|${r.height}` : "";
      if (key !== last) {
        last = key;
        setRect(r);
      }
      // Bring it into view, and again if a live update or a reload cut the
      // scroll short (at most 3 tries a step, so the visitor can scroll away).
      if (el && r && selector) {
        const inView = r.top >= 0 && r.bottom <= window.innerHeight;
        const tries = shown.current?.startsWith(selector + "#") ? Number(shown.current.split("#").pop()) : 0;
        if (!inView && tries < 3 && performance.now() - lastScroll > 1200) {
          shown.current = `${selector}#${tries + 1}`;
          lastScroll = performance.now();
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [selector]);
  return selector ? rect : null;
}
