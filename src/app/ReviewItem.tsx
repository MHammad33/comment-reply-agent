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
// ownerOnly: a YouTube comment seen by a visitor. Read only: approving would
// post as the owner's channel, so only the signed-in owner gets the buttons.
// ownComment: the visitor's own YouTube comment, claimed on the tour
// (src/lib/tourClaim.ts). Approve, Reject or Regenerate; never Edit, since
// that would post the visitor's own words as the channel.
export function ReviewItem({
  comment,
  linkBase,
  showLabel = true,
  showPost = true,
  ownerOnly = false,
  ownComment = false,
  brandName,
}: {
  comment: CommentListItem;
  linkBase: string;
  showLabel?: boolean;
  showPost?: boolean;
  ownerOnly?: boolean;
  ownComment?: boolean;
  brandName: string;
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
      id={`c-${comment.id}`}
      className="scroll-mt-24 px-4 py-5 outline-none sm:px-6 transition-colors focus:bg-accent/[0.06] focus:shadow-[inset_3px_0_0_0_var(--color-accent)]"
      tabIndex={-1}
      data-row
    >
      <div className="flex items-start gap-3">
        <span className="hidden sm:block">
          <Avatar name={comment.authorName} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px]">
            <Avatar name={comment.authorName} size="sm" className="sm:hidden" />
            <span className="min-w-0 break-all font-semibold sm:break-normal">{comment.authorName}</span>
            <TimeAgo iso={comment.createdAt} className="text-[13px] text-muted" />
            <span className="text-[13px] text-muted">· {comment.platform === "youtube" ? "YouTube" : "Sandbox"}</span>
            {showLabel && comment.label && <LabelBadge label={comment.label} />}
            {chip && <Badge tone={chip.tone}>{chip.text}</Badge>}
            {comment.editedAt && (
              <span title="The author changed this comment after it came in. The reply was drafted again for the new text.">
                <Badge tone="amber">Edited on {comment.platform === "youtube" ? "YouTube" : "the post"}</Badge>
              </span>
            )}
          </div>
          {showPost && <div className="truncate text-[13px] text-muted">on {comment.postTitle}</div>}
          <p className="mt-1.5 whitespace-pre-line break-words text-[17px] leading-snug">{comment.text}</p>

          {drafting && <DraftingLine drafting={drafting} />}

          {reply && (
            <div data-tour="draft" className={`mt-3 overflow-hidden rounded-xl text-[15px] leading-relaxed ${decided ? "bg-emerald-500/10" : "bg-fill"}`}>
              <div className="px-4 py-3">
                {/* Says whose words these are, so the reply never reads as a second comment. */}
                <div className="mb-1 flex items-center gap-1.5 text-[13px] text-muted">
                  <span aria-hidden>↳</span>
                  <span className="font-semibold">Reply from {brandName}</span>
                  <span>· {decided ? (reply.status === "edited" ? "edited by you" : "approved") : editing ? "editing" : "draft"}</span>
                </div>
                {editing ? (
                  <textarea
                    className="w-full rounded-lg bg-surface p-3 text-base outline-none ring-1 ring-border focus:ring-3 focus:ring-accent/40 sm:text-[15px]"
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
              </div>
              {/* Two levels: red means do not approve as is, amber means check a fact first.
                  A full-width band, so it is the first thing seen before Approve.
                  "Why?" only comes with a warning; on a plain draft it is noise. */}
              {(thin || checks.length > 0) && (
                <div className={`px-4 py-2.5 text-[13px] ${thin ? "bg-red-500/12" : "bg-amber-500/15"}`}>
                  <span className="mr-1.5" aria-hidden>
                    {thin ? "⛔" : "⚠️"}
                  </span>
                  {thin ? (
                    <span className="font-semibold text-danger" data-testid="thin-draft">
                      {THIN_MESSAGE[thin]}
                    </span>
                  ) : (
                    <span className="font-semibold text-warning" title="The draft talks about these. Check them against your facts before approving.">
                      Check before approving: {checks.join(", ")}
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
                </div>
              )}
            </div>
          )}

      {reply?.post && comment.undoUntil ? (
        <UndoLine
          until={comment.undoUntil}
          busy={busy}
          onUndo={ownerOnly || ownComment ? null : () => run(`/api/replies/${reply.id}/undo`)}
          fallback={<PostingLine post={reply.post} busy={busy} onRetry={ownerOnly || ownComment ? null : () => run(`/api/replies/${reply.id}/post`)} />}
        />
      ) : (
        reply?.post && <PostingLine post={reply.post} busy={busy} onRetry={ownerOnly || ownComment ? null : () => run(`/api/replies/${reply.id}/post`)} />
      )}

      {undecided && ownerOnly && (
        <p className="mt-3 text-[13px] text-muted" data-testid="owner-only">
          Approving posts this reply on YouTube, so only the channel owner can do it.{" "}
          <a href="/sandbox" target="_blank" className="font-medium text-accent-text hover:underline">
            Try the full loop on the sandbox post ↗
          </a>
        </p>
      )}

      {undecided && ownComment && reply && (
        <div className="mt-3 flex flex-wrap items-center gap-2" data-tour="actions">
          {reply.draftText && (
            <Button variant="primary" className="w-full sm:w-auto" data-tour="approve" disabled={busy} onClick={() => run(`/api/replies/${reply.id}/approve`)}>
              Approve
            </Button>
          )}
          <Button variant="ghost" data-tour="reject" disabled={busy} onClick={() => run(`/api/replies/${reply.id}/reject`)}>
            Reject
          </Button>
          <Button variant="ghost" data-tour="regenerate" disabled={locked} onClick={() => run(`/api/comments/${comment.id}/draft`)}>
            Regenerate
          </Button>
        </div>
      )}

      {undecided && !ownerOnly && !ownComment && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {!reply && drafting?.state === "needs_attention" && (
            <Button disabled={locked} onClick={() => run(`/api/comments/${comment.id}/draft`)}>
              Draft reply
            </Button>
          )}
          {reply && !editing && (
            <>
              {reply.draftText && (
                <Button variant={thin ? "ghost" : "primary"} className={thin ? "" : "w-full sm:w-auto"} data-key="a" data-tour="approve" disabled={busy} onClick={() => run(`/api/replies/${reply.id}/approve`)}>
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
              <Button variant="primary" className="w-full sm:w-auto" disabled={busy} onClick={() => run(`/api/replies/${reply.id}/edit`, { text })}>
                Save and approve
              </Button>
              <Button disabled={busy} onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </>
          )}
        </div>
      )}
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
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
    return <p className="mt-2 text-sm text-danger">Needs attention: {drafting.message}</p>;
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
    <p className="mt-2 text-sm text-warning">
      {drafting.message}
      {when}
    </p>
  );
}

// Just approved: a few seconds to take it back before it goes out.
// Server render has no clock yet (now is 0): show Undo without the count.
// onUndo null: a visitor watching the owner's YouTube reply, no button.
function UndoLine({ until, busy, onUndo, fallback }: { until: string; busy: boolean; onUndo: (() => void) | null; fallback: React.ReactNode }) {
  const now = useNow();
  const left = new Date(until).getTime() - now;
  if (now && left <= 0) return fallback;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm" data-testid="undo">
      <Badge tone="green">Approved</Badge>
      <span className="text-muted" suppressHydrationWarning>
        {now ? `Posting in ${Math.ceil(left / 1000)} s` : "Posting shortly"}
      </span>
      {onUndo && (
        <Button disabled={busy} data-key="u" onClick={onUndo}>
          Undo
        </Button>
      )}
    </div>
  );
}

// Where an approved reply is on its way out. Status chip plus one plain line.
// onRetry null: a visitor, who sees the state but no retry button.
function PostingLine({ post, busy, onRetry }: { post: PostView; busy: boolean; onRetry: (() => void) | null }) {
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
          <span className="text-warning">{post.error}</span>
        </>
      )}
      {post.state === "failed" && (
        <>
          <Badge tone="red">Not posted</Badge>
          <span className="text-danger">{post.error}</span>
          {onRetry && (
            <Button disabled={busy} onClick={onRetry}>
              Retry posting
            </Button>
          )}
        </>
      )}
      {post.state === "not_postable" && (
        <>
          <Badge tone="outline">Not posted</Badge>
          <span className="text-muted">{post.error}</span>
          {onRetry && (
            <Button variant="ghost" disabled={busy} onClick={onRetry}>
              Try again
            </Button>
          )}
        </>
      )}
    </div>
  );
}
