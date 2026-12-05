"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { CommentListItem, PostView } from "@/lib/comments";
import { formatWait, type DraftingState } from "@/lib/drafting/state";
import { THIN_MESSAGE } from "@/lib/ai/thin";
import { Avatar } from "./ui/Avatar";
import { Badge, LabelBadge, type BadgeTone } from "./ui/Badge";
import { Button } from "./ui/Button";
import { useNow } from "./ui/clock";
import { ReplyText } from "./ui/ReplyText";
import { TimeAgo } from "./ui/TimeAgo";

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
// showLabel / showPost: the inbox hides the label badge inside its own section,
// and the post title when it is the same as the card above.
export function ReviewItem({
  comment,
  linkBase,
  showLabel = true,
  showPost = true,
}: {
  comment: CommentListItem;
  linkBase: string;
  showLabel?: boolean;
  showPost?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [showWhy, setShowWhy] = useState(false);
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

  // Status chip only while something is happening, or once it is decided.
  // A plain drafted card has none; posting has its own line below.
  const chip: { tone: BadgeTone; text: string } | null =
    drafting && comment.status === "new"
      ? { tone: CHIP[drafting.state], text: STATE_LABEL[drafting.state] }
      : comment.status === "rejected"
        ? { tone: "outline", text: "Rejected" }
        : comment.status === "approved" && !reply?.post
          ? { tone: "outline", text: "Approved" }
          : null;
  const decided = reply?.status === "approved" || reply?.status === "edited";
  // A bare link is not worth one click: drafting again becomes the main action.
  const thin = !editing ? (reply?.thin ?? null) : null;
  const checks = reply?.status === "draft" && !editing ? reply.flags : [];

  return (
    <li
      className="px-4 py-4 outline-none focus:bg-zinc-50 focus:shadow-[inset_3px_0_0_0_var(--color-zinc-400)] dark:focus:bg-zinc-800/40"
      tabIndex={-1}
      data-row
    >
      <div className="flex items-start gap-3">
        <Avatar name={comment.authorName} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <span className="font-semibold">{comment.authorName}</span>
            <TimeAgo iso={comment.createdAt} className="text-xs text-muted" />
            <span className="text-xs text-muted">· {comment.platform === "youtube" ? "YouTube" : "Sandbox"}</span>
            {showLabel && comment.label && <LabelBadge label={comment.label} />}
            {chip && <Badge tone={chip.tone}>{chip.text}</Badge>}
          </div>
          {showPost && <div className="truncate text-xs text-muted">on {comment.postTitle}</div>}
          <p className="mt-2 whitespace-pre-line break-words">{comment.text}</p>

          {drafting && <DraftingLine drafting={drafting} />}

          {reply && (
            <div
              className={`mt-3 border-l-2 pl-3 text-sm ${
                decided ? "border-emerald-400 dark:border-emerald-500/60" : "border-zinc-300 dark:border-zinc-600"
              }`}
            >
              {decided && (
                <div className="mb-1 text-xs font-medium text-muted">{reply.status === "edited" ? "Your edited reply" : "Approved reply"}</div>
              )}
              {editing ? (
                <textarea
                  className="w-full rounded-md border border-border bg-surface p-2 outline-none focus:border-zinc-400 focus:ring-2 focus:ring-zinc-400/30"
                  rows={3}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  aria-label="Reply text"
                />
              ) : (
                <p className="whitespace-pre-line break-words">
                  {shown ? (
                    <ReplyText text={shown} linkBase={linkBase} clickable={decided} />
                  ) : (
                    <em className="text-muted">No reply suggested ({comment.label === "spam" ? "spam" : "nothing to add"}). Reject to hide it.</em>
                  )}
                </p>
              )}
              {/* Two levels: red means do not approve as is, amber means check a fact first.
                  "Why?" only comes with a warning; on a plain draft it is noise. */}
              {(thin || checks.length > 0) && (
                <p className="mt-1.5 text-xs">
                  {thin ? (
                    <span className="font-medium text-red-700 dark:text-red-300" data-testid="thin-draft">
                      {THIN_MESSAGE[thin]}
                    </span>
                  ) : (
                    <span
                      className="font-medium text-amber-700 dark:text-amber-300"
                      title="The draft talks about these. Check them against your facts before approving."
                    >
                      Check facts: {checks.join(", ")}
                    </span>
                  )}
                  {reply.reason && (
                    <>
                      <span className="text-muted"> · </span>
                      <button
                        type="button"
                        className="text-muted underline-offset-2 hover:text-foreground hover:underline"
                        aria-expanded={showWhy}
                        title={`Drafted by ${reply.provider} in ${reply.latencyMs} ms`}
                        onClick={() => setShowWhy((v) => !v)}
                      >
                        {showWhy ? "Hide why" : "Why?"}
                      </button>
                      {showWhy && <span className="text-muted"> {reply.reason}</span>}
                    </>
                  )}
                </p>
              )}
            </div>
          )}

      {reply?.post && comment.undoUntil ? (
        <UndoLine
          until={comment.undoUntil}
          busy={busy}
          onUndo={() => run(`/api/replies/${reply.id}/undo`)}
          fallback={<PostingLine post={reply.post} busy={busy} onRetry={() => run(`/api/replies/${reply.id}/post`)} />}
        />
      ) : (
        reply?.post && <PostingLine post={reply.post} busy={busy} onRetry={() => run(`/api/replies/${reply.id}/post`)} />
      )}

      {undecided && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {!reply && drafting?.state === "needs_attention" && (
            <Button disabled={locked} onClick={() => run(`/api/comments/${comment.id}/draft`)}>
              Draft reply
            </Button>
          )}
          {reply && !editing && (
            <>
              {reply.draftText && (
                <Button variant={thin ? "ghost" : "primary"} data-key="a" disabled={busy} onClick={() => run(`/api/replies/${reply.id}/approve`)}>
                  Approve
                </Button>
              )}
              <Button
                variant="ghost"
                data-key="e"
                disabled={busy}
                onClick={() => {
                  setText(reply.draftText ?? "");
                  setEditing(true);
                }}
              >
                Edit
              </Button>
              <Button variant="ghost" data-key="x" disabled={busy} onClick={() => run(`/api/replies/${reply.id}/reject`)}>
                Reject
              </Button>
              <Button variant={thin ? "primary" : "ghost"} data-key="r" disabled={locked} onClick={() => run(`/api/comments/${comment.id}/draft`)}>
                Regenerate
              </Button>
            </>
          )}
          {reply && editing && (
            <>
              <Button variant="primary" disabled={busy} onClick={() => run(`/api/replies/${reply.id}/edit`, { text })}>
                Save and approve
              </Button>
              <Button disabled={busy} onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </>
          )}
        </div>
      )}
      {error && <p className="mt-2 text-sm text-red-700 dark:text-red-300">{error}</p>}
        </div>
      </div>
    </li>
  );
}

const STATE_LABEL: Record<DraftingState["state"], string> = {
  queued: "Queued",
  drafting: "Drafting",
  waiting: "Waiting",
  needs_attention: "Needs attention",
};
const CHIP: Record<DraftingState["state"], BadgeTone> = {
  queued: "outline",
  drafting: "blue",
  waiting: "amber",
  needs_attention: "red",
};

function DraftingLine({ drafting }: { drafting: DraftingState }) {
  const now = useNow();
  if (drafting.state === "needs_attention") {
    return <p className="mt-2 text-sm text-red-700 dark:text-red-300">Needs attention: {drafting.message}</p>;
  }
  if (drafting.state !== "waiting") {
    return <p className="mt-2 text-sm text-muted">{drafting.message}</p>;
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
    <p className="mt-2 text-sm text-amber-800 dark:text-amber-300">
      {drafting.message}
      {when}
    </p>
  );
}

// Just approved: a few seconds to take it back before it goes out.
// Server render has no clock yet (now is 0): show Undo without the count.
function UndoLine({ until, busy, onUndo, fallback }: { until: string; busy: boolean; onUndo: () => void; fallback: React.ReactNode }) {
  const now = useNow();
  const left = new Date(until).getTime() - now;
  if (now && left <= 0) return fallback;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm" data-testid="undo">
      <Badge tone="green">Approved</Badge>
      <span className="text-muted" suppressHydrationWarning>
        {now ? `Posting in ${Math.ceil(left / 1000)} s` : "Posting shortly"}
      </span>
      <Button disabled={busy} data-key="u" onClick={onUndo}>
        Undo
      </Button>
    </div>
  );
}

// Where an approved reply is on its way out. Status chip plus one plain line.
function PostingLine({ post, busy, onRetry }: { post: PostView; busy: boolean; onRetry: () => void }) {
  const at = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "");
  const waiting = post.state === "pending" && post.error;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm" data-testid="post-state">
      {post.state === "posted" && (
        <>
          <Badge tone="green">Posted</Badge>
          <span className="text-muted" suppressHydrationWarning>at {at(post.at)}</span>
          {post.url && (
            <a href={post.url} target="_blank" rel="noopener noreferrer" className="underline">
              View reply
            </a>
          )}
        </>
      )}
      {(post.state === "posting" || (post.state === "pending" && !waiting)) && <Badge tone="blue">Posting…</Badge>}
      {waiting && (
        <>
          <Badge tone="amber">Waiting</Badge>
          <span className="text-amber-800 dark:text-amber-300">{post.error}</span>
        </>
      )}
      {post.state === "failed" && (
        <>
          <Badge tone="red">Not posted</Badge>
          <span className="text-red-700 dark:text-red-300">{post.error}</span>
          <Button disabled={busy} onClick={onRetry}>
            Retry posting
          </Button>
        </>
      )}
      {post.state === "not_postable" && (
        <>
          <Badge tone="outline">Not posted</Badge>
          <span className="text-muted">{post.error}</span>
          <Button variant="ghost" disabled={busy} onClick={onRetry}>
            Try again
          </Button>
        </>
      )}
    </div>
  );
}
