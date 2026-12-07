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

const S = { welcome: 0, comment: 1, confirm: 2, arrived: 3, draft: 4, approve: 5, reject: 6, regen: 7, posted: 8 } as const;
const COUNTED = 8; // "Step n of 8" (comment .. posted)
const INBOX = "/?source=youtube";

function load(): Saved {
  try {
    const s: Saved = { ...FRESH, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
    // The tour used to go on to the Report (steps 9 and 10).
    return { ...s, step: Math.min(s.step, S.posted) };
  } catch {
    return FRESH;
  }
}

const isApproved = (c: TourComment | null) => c?.reply?.status === "approved" || c?.reply?.status === "edited";
const isRejected = (c: TourComment | null) => c?.status === "rejected" || c?.reply?.status === "rejected";
const isDrafted =(c: TourComment | null) => !!c?.reply && c.status !== "new";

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

  // Moves on only if the tour is still on one of `from`. A status check sent
  // before the visitor acted can answer after it; checked against the step
  // at that moment, it can never send them back.
  const move = useCallback((from: number[], to: number) => {
    setSaved((prev) => {
      if (prev.status !== "active" || !from.includes(prev.step)) return prev;
      const next = { ...prev, step: to };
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
    // Move on when the server shows it happened.
    if (d.comment) {
      // A comment is picked: never wait for one again.
      if (isApproved(d.comment)) move([S.approve, S.reject, S.regen], S.posted);
    } else if (d.candidates.length) {
      move([S.comment], S.confirm);
    } else {
      // The offered comment is gone (deleted, or someone else picked it).
      move([S.confirm], S.comment);
    }
  }, [saved.since, saved.skip, move]);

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
  const target = useTargetRect(targetFor(step, c?.id ?? null, candidate?.id ?? null, isApproved(c)));
  const rect = target?.rect ?? null;

  if (!data || data.owner || !data.connected || pathname.startsWith("/r/")) return null;
  if (saved.status === "skipped" || saved.status === "done") return null;

  const skip = () => save({ status: "skipped" });
  const pause = () => save({ status: "paused" });
  const finish = () => save({ status: "done" });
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
    // This browser already picked a comment: carry on with it, or start over.
    // A rejected comment has nothing left to show: only Start over.
    const resume = c && !isRejected(c) && (() => go(isApproved(c) ? S.posted : isDrafted(c) ? S.draft : S.arrived, `${INBOX}#c-${c.id}`));
    return (
      <Centered>
        <h2 className="text-xl font-semibold tracking-tight">Try it on real YouTube</h2>
        <p className="mt-2 text-[15px] text-muted">AI drafts replies to a brand&apos;s comments. A person approves before anything posts.</p>
        {c && resume ? (
          <p className="mt-2 text-[15px] text-muted">
            Your comment: <strong className="text-foreground">{c.authorName}</strong>, &ldquo;{c.text}&rdquo;
          </p>
        ) : (
          <p className="mt-2 text-[15px] text-muted">Comment on a real video, approve the reply, and see it on YouTube. 2 minutes.</p>
        )}
        <div className="mt-5 flex items-center justify-between gap-3">
          <button type="button" onClick={skip} className="text-[15px] text-muted hover:text-foreground">
            Skip
          </button>
          {resume ? (
            <span className="flex flex-wrap justify-end gap-2">
              <Button onClick={() => void startCommenting()}>Start over</Button>
              <Button variant="primary" onClick={resume}>
                Continue with it
              </Button>
            </span>
          ) : (
            <Button variant="primary" onClick={() => void startCommenting()}>
              Start
            </Button>
          )}
        </div>
      </Centered>
    );
  }

  // Each step happens on one page. Elsewhere, or when minimized, a pill
  // brings the visitor back. Only the pill's ✕ ends the tour.
  const offPage = pathname !== "/";
  if (offPage || saved.status === "paused") {
    const href = c ? `${INBOX}#c-${c.id}` : INBOX;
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
  const rejected = isRejected(c) && (
    <Body title="Rejected" next={finish} nextLabel="Finish">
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
        <Body title="Regenerate" next={() => go(S.posted)}>
          Writes a new draft if this one isn&apos;t right.
          {findIt}
        </Body>
      );
      break;
    case S.posted:
      bubble =
        c?.reply?.postState === "posted" ? (
          <Body title="It's on YouTube" next={finish} nextLabel="Finish">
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
          <Body title="It couldn't be posted" next={finish} nextLabel="Finish">
            YouTube refused it. The card says why.
          </Body>
        ) : !isApproved(c) ? (
          <Body title="See it on YouTube" next={finish} nextLabel="Finish">
            Approve it and the reply goes live under your comment. Or finish here.
            {findIt}
          </Body>
        ) : (
          <Body title="Posting to YouTube" waiting="Posting">
            Sending it to YouTube…
            {findIt}
          </Body>
        );
      break;
  }

  return (
    <>
      <ScrollLock />
      {target ? (
        // Placed on the page, not the screen: while the page scrolls to the
        // element it moves with it, and the glide is only from one element
        // to the next.
        <div
          aria-hidden
          className={`pointer-events-none z-40 rounded-xl ring-2 ring-accent transition-[top,left,width,height] duration-300 ease-out motion-reduce:transition-none ${target.fixed ? "fixed" : "absolute"}`}
          style={{
            top: target.box.top - 6,
            left: target.box.left - 6,
            width: target.box.width + 12,
            height: target.box.height + 12,
            boxShadow: "0 0 0 9999px rgb(0 0 0 / 0.55)",
          }}
        />
      ) : (
        <div aria-hidden className="pointer-events-none fixed inset-0 z-40 bg-black/55" />
      )}
      <Bubble rect={rect} moving={!!target?.moving} n={step} onClose={pause}>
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
function targetFor(step: number, commentId: string | null, candidateId: string | null, approved: boolean): string | null {
  const card = commentId ? `#c-${commentId}` : null;
  switch (step) {
    case S.confirm:
      return candidateId && `#c-${candidateId}`;
    case S.arrived:
      return card;
    case S.posted:
      // Not approved yet: point at Approve.
      return card && (approved ? card : `${card} [data-tour=approve] || ${card}`);
    case S.draft:
      return card && `${card} [data-tour=draft] || ${card}`;
    case S.regen:
      return card && `${card} [data-tour=regenerate] || ${card}`;
    case S.reject:
      return card && `${card} [data-tour=reject] || ${card}`;
    case S.approve:
      return card && `${card} [data-tour=approve] || ${card}`;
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
function Bubble({
  rect,
  moving,
  n,
  onClose,
  children,
}: {
  rect: DOMRect | null;
  // While the element moves (the page scrolling to it), the bubble waits
  // hidden and fades in beside it once it stops, instead of chasing it.
  moving: boolean;
  n: number;
  onClose: () => void;
  children: React.ReactNode;
}) {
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
    // First place with room, so the bubble never covers what is lit:
    // below, to the right, above, to the left. Else pinned to the bottom.
    const vw = window.innerWidth;
    const gap = 18;
    const alignedLeft = Math.min(Math.max(12, rect.left), vw - BUBBLE_W - 12);
    const sideTop = Math.min(Math.max(12, rect.top - 8), vh - height - 12);
    if (rect.bottom + gap + height <= vh - 12) style = { top: rect.bottom + gap, left: alignedLeft };
    else if (rect.right + gap + BUBBLE_W <= vw - 12) style = { top: sideTop, left: rect.right + gap };
    else if (rect.top - gap - height >= 12) style = { top: rect.top - gap - height, left: alignedLeft };
    else if (rect.left - gap - BUBBLE_W >= 12) style = { top: sideTop, left: rect.left - gap - BUBBLE_W };
    else style = { top: vh - height - 12, left: alignedLeft };
    style.width = BUBBLE_W;
  } else if (!small) {
    style = { top: Math.max(12, (vh - height) / 2), left: "50%", width: BUBBLE_W, transform: "translateX(-50%)" };
  }
  return (
    <div
      ref={measure}
      role="dialog"
      aria-label="Tour"
      className={`fixed z-50 max-h-[calc(100vh-24px)] overflow-y-auto rounded-2xl bg-surface p-4 shadow-2xl ring-1 ring-black/10 dark:ring-white/10 ${small ? "inset-x-2 bottom-2" : ""} ${
        moving && !small ? "pointer-events-none opacity-0" : "opacity-100 transition-opacity duration-200"
      }`}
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

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ScrollLock />
      {/* Clicks on the dimmed page do nothing: a stray click must not end the tour. */}
      <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-2 sm:items-center sm:p-4">
        <div role="dialog" aria-modal className="w-full max-w-md rounded-2xl bg-surface p-6 shadow-2xl" data-testid="tour-welcome">
          {children}
        </div>
      </div>
    </>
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

// While the page is dimmed, it doesn't scroll: the spotlight stays on its
// element. The tour itself still scrolls to each element (scrollIntoView
// works on a locked page), and the bubble scrolls inside if it is tall.
function ScrollLock() {
  useEffect(() => {
    const html = document.documentElement;
    const before = { overflow: html.style.overflow, gutter: html.style.scrollbarGutter, pad: document.body.style.paddingBottom };
    html.style.overflow = "hidden";
    // Room below the last card, so any element can scroll to the middle of
    // the screen with space under it for the bubble.
    document.body.style.paddingBottom = "60vh";
    // Keep the scrollbar's space, so the page doesn't shift sideways.
    html.style.scrollbarGutter = "stable";
    return () => {
      html.style.overflow = before.overflow;
      html.style.scrollbarGutter = before.gutter;
      document.body.style.paddingBottom = before.pad;
    };
  }, []);
  return null;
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
type Target = {
  // On screen, for placing the bubble.
  rect: DOMRect;
  // Where the spotlight goes: page coordinates, so it moves with the page
  // while it scrolls, or screen coordinates for an element in a fixed bar.
  box: { top: number; left: number; width: number; height: number };
  fixed: boolean;
  // Moved in the last moment (scrolling to it, or the page changed).
  moving: boolean;
};

function inFixedBar(el: Element): boolean {
  for (let e: Element | null = el; e; e = e.parentElement) {
    const p = getComputedStyle(e).position;
    if (p === "fixed" || p === "sticky") return true;
  }
  return false;
}

function useTargetRect(selector: string | null): Target | null {
  const [target, setTarget] = useState<Target | null>(null);
  const shown = useRef<string | null>(null);
  useEffect(() => {
    let frame = 0;
    let last = "";
    let lastEl: Element | null = null;
    let fixed = false;
    let lastScroll = 0;
    let movedAt = 0;
    let moving = false;
    const tick = () => {
      const el = selector ? selector.split(" || ").reduce<Element | null>((found, sel) => found ?? document.querySelector(sel), null) : null;
      if (el !== lastEl) {
        lastEl = el;
        fixed = el ? inFixedBar(el) : false;
      }
      const r = el?.getBoundingClientRect() ?? null;
      const key = r ? `${r.top}|${r.left}|${r.width}|${r.height}` : "";
      const now = performance.now();
      if (key !== last) movedAt = now;
      const nowMoving = now - movedAt < 180;
      if (key !== last || nowMoving !== moving) {
        last = key;
        moving = nowMoving;
        const dx = fixed ? 0 : window.scrollX;
        const dy = fixed ? 0 : window.scrollY;
        setTarget(r && { rect: r, box: { top: r.top + dy, left: r.left + dx, width: r.width, height: r.height }, fixed, moving });
      }
      // Bring it into view, and again if a live update or a reload cut the
      // scroll short (at most 3 tries a step, so the visitor can scroll away).
      if (el && r && selector) {
        const inView = r.top >= 0 && r.bottom <= window.innerHeight;
        const tries = shown.current?.startsWith(selector + "#") ? Number(shown.current.split("#").pop()) : 0;
        // Once per step to center it, then again only if it is out of view.
        if ((tries === 0 || !inView) && tries < 3 && performance.now() - lastScroll > 1200) {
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
  return selector ? target : null;
}
