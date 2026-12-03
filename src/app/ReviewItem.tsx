"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { CommentListItem } from "@/lib/comments";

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

export function ReviewItem({ comment }: { comment: CommentListItem }) {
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

  return (
    <li className="rounded border border-zinc-300 p-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">{comment.authorName}</span>
        <span className="text-zinc-500">on {comment.postTitle}</span>
        {comment.label && <span className="rounded bg-zinc-500/15 px-2 py-0.5 text-xs">{comment.label}</span>}
        <span className="rounded border border-zinc-300 px-2 py-0.5 text-xs">{comment.status}</span>
      </div>
      <p className="mt-2">{comment.text}</p>

      {comment.lastError && comment.status === "new" && (
        <p className="mt-2 text-sm text-red-700">Last attempt failed: {comment.lastError}</p>
      )}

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
            <p className="mt-1">{shown ?? <em className="text-zinc-500">No reply suggested (spam). Reject to hide it.</em>}</p>
          )}
        </div>
      )}

      {undecided && (
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          {!reply && (
            <Button disabled={busy} onClick={() => run(`/api/comments/${comment.id}/draft`)}>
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
              <Button disabled={busy} onClick={() => run(`/api/comments/${comment.id}/draft`)}>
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

function Button(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className="rounded border border-zinc-400 px-3 py-1 hover:bg-zinc-500/10 disabled:opacity-50"
    />
  );
}
