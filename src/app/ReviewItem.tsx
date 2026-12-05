"use client";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import type { CommentListItem } from "@/lib/comments";
import { formatWait, type DraftingState } from "@/lib/drafting/state";

async function post(url: string, body?: unknown): Promise<string | null> {
  const res = await fetch(url, {
    method: "POST",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.ok) return null;
  const data = await res.json().catch(() => ({}));
  return data.error ?? `Request failed (${res.status})`;
}

// linkBase is APP_BASE_URL from the server: only our own short links become clickable.
export function ReviewItem({ comment, linkBase }: { comment: CommentListItem; linkBase: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const reply = comment.reply;
  const [text, setText] = useState(reply?.draftText ?? "");

  async function run(url: string, body?: unknown) {
    setBusy(true);
    setError(null);
    const err = await post(url, body);
    setBusy(false);
    if (err) return setError(err);
    setEditing(false);
    router.refresh();
  }

  const undecided = comment.status === "new" || comment.status === "drafted";
  const shown = reply?.finalText ?? reply?.draftText;
  const drafting = comment.drafting;
  // A worker has it: a click would only get "Already drafting".
  const locked = busy || drafting?.state === "drafting";

  return (
    <li className="rounded border border-zinc-300 p-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">{comment.authorName}</span>
        <span className="text-zinc-500">on {comment.postTitle}</span>
        {comment.label && <span className="rounded bg-zinc-500/15 px-2 py-0.5 text-xs">{comment.label}</span>}
        <span className={`rounded border px-2 py-0.5 text-xs ${drafting ? CHIP[drafting.state] : "border-zinc-300"}`}>
          {drafting && comment.status === "new" ? STATE_LABEL[drafting.state] : comment.status}
        </span>
      </div>
      <p className="mt-2">{comment.text}</p>

      {drafting && <DraftingLine drafting={drafting} />}

      {reply && (
        <div className="mt-3 border-l-4 border-zinc-300 pl-3 text-sm">
          <p className="text-zinc-500">
            Why: {reply.reason} <span className="text-xs">({reply.provider}, {reply.latencyMs} ms)</span>
          </p>
          {editing ? (
            <textarea
              className="mt-2 w-full rounded border border-zinc-400 bg-transparent p-2"
              rows={3}
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-label="Reply text"
            />
          ) : (
            <p className="mt-1">{shown ? <ReplyText text={shown} linkBase={linkBase} clickable={reply?.status === "approved" || reply?.status === "edited"} /> : <em className="text-zinc-500">No reply suggested ({comment.label === "spam" ? "spam" : "nothing to add"}). Reject to hide it.</em>}</p>
          )}
          {reply.status === "draft" && reply.flags.length > 0 && !editing && (
            <p className="mt-2 text-amber-700" title="The draft talks about these. Check them against your facts before approving.">
              Check: {reply.flags.join(", ")}
            </p>
          )}
        </div>
      )}

      {undecided && (
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          {!reply && drafting?.state === "needs_attention" && (
            <Button disabled={locked} onClick={() => run(`/api/comments/${comment.id}/draft`)}>
              Draft reply
            </Button>
          )}
          {reply && !editing && (
            <>
              {reply.draftText && (
                <Button disabled={busy} onClick={() => run(`/api/replies/${reply.id}/approve`)}>
                  Approve
                </Button>
              )}
              <Button
                disabled={busy}
                onClick={() => {
                  setText(reply.draftText ?? "");
                  setEditing(true);
                }}
              >
                Edit
              </Button>
              <Button disabled={busy} onClick={() => run(`/api/replies/${reply.id}/reject`)}>
                Reject
              </Button>
              <Button disabled={locked} onClick={() => run(`/api/comments/${comment.id}/draft`)}>
                Regenerate
              </Button>
            </>
          )}
          {reply && editing && (
            <>
              <Button disabled={busy} onClick={() => run(`/api/replies/${reply.id}/edit`, { text })}>
                Save and approve
              </Button>
              <Button disabled={busy} onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </>
          )}
        </div>
      )}
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
    </li>
  );
}

const STATE_LABEL: Record<DraftingState["state"], string> = {
  queued: "Queued",
  drafting: "Drafting",
  waiting: "Waiting",
  needs_attention: "Needs attention",
};
const CHIP: Record<DraftingState["state"], string> = {
  queued: "border-zinc-300",
  drafting: "border-blue-400 text-blue-700",
  waiting: "border-amber-400 text-amber-700",
  needs_attention: "border-red-400 text-red-700",
};

function DraftingLine({ drafting }: { drafting: DraftingState }) {
  const now = useNow();
  if (drafting.state === "needs_attention") {
    return <p className="mt-2 text-sm text-red-700">Needs attention: {drafting.message}</p>;
  }
  if (drafting.state !== "waiting") {
    return <p className="mt-2 text-sm text-zinc-500">{drafting.message}</p>;
  }
  const until = new Date(drafting.until);
  const left = until.getTime() - now;
  // The server render has no clock (now is 0): show the message, the time follows on the client.
  const when = !now
    ? ""
    : left <= 0
      ? ", retrying shortly"
      : left <= 60 * 60_000
        ? `, retrying in ${left <= 60_000 ? "" : "about "}${formatWait(left)}`
        : `, resumes at ${until.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
  return (
    <p className="mt-2 text-sm text-amber-700">
      {drafting.message}
      {when}
    </p>
  );
}

// One shared one-second clock for every countdown on the page. 0 on the
// server and during hydration, so server and client HTML match.
let clockNow = 0;
let clockTimer: ReturnType<typeof setInterval> | null = null;
const clockListeners = new Set<() => void>();
function subscribeClock(listener: () => void) {
  clockListeners.add(listener);
  if (!clockTimer) {
    clockNow = Date.now();
    clockTimer = setInterval(() => {
      clockNow = Date.now();
      clockListeners.forEach((l) => l());
    }, 1000);
  }
  return () => {
    clockListeners.delete(listener);
    if (!clockListeners.size && clockTimer) {
      clearInterval(clockTimer);
      clockTimer = null;
    }
  };
}
function useNow(): number {
  return useSyncExternalStore(subscribeClock, () => clockNow, () => 0);
}

// Draft placeholders show as a chip. In approved replies, our own short links
// are clickable. Draft text comes from the model, which reads commenter text,
// so other URLs (or any URL in a draft) stay plain text.
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function ReplyText({ text, linkBase, clickable }: { text: string; linkBase: string; clickable: boolean }) {
  const parts = new RegExp(`(\\{\\{link\\}\\}|${escapeRe(linkBase)}/r/[A-Za-z0-9]{8}(?![A-Za-z0-9]))`);
  return (
    <>
      {text.split(parts).map((part, i) => {
        if (part === "{{link}}") {
          return (
            <span key={i} className="rounded bg-zinc-500/15 px-1.5 py-0.5 text-xs" title="Becomes a tracked link on approval">
              [tracked link]
            </span>
          );
        }
        if (i % 2 === 1 && clickable) {
          return (
            <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="underline">
              {part}
            </a>
          );
        }
        return <span key={i}>{part}</span>;
      })}
    </>
  );
}

function Button(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className="rounded border border-zinc-400 px-3 py-1 hover:bg-zinc-500/10 disabled:opacity-50"
    />
  );
}
