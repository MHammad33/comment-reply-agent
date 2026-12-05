"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "../../ui/Button";

const field =
  "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-zinc-400 focus:ring-2 focus:ring-zinc-400/30";

// A visitor comments as a customer. The comment goes into Brewline's inbox,
// gets drafted, and its reply shows up here once the team approves it.
export function SandboxCommentForm({ postId }: { postId: string }) {
  const router = useRouter();
  const [authorName, setAuthorName] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    const res = await fetch("/api/comments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ postId, authorName, text }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMessage({ ok: false, text: data.error ?? `Could not post (${res.status})` });
    setText("");
    setMessage({ ok: true, text: "Posted. It is in Brewline's inbox now; the reply appears here once the team approves it." });
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          className={`${field} sm:w-40`}
          placeholder="Your name"
          aria-label="Your name"
          value={authorName}
          maxLength={80}
          required
          onChange={(e) => setAuthorName(e.target.value)}
        />
        <textarea
          className={`${field} min-h-[40px] flex-1 resize-y`}
          placeholder="Ask about price, shipping, or say what you think..."
          aria-label="Comment"
          rows={1}
          value={text}
          maxLength={1000}
          required
          onChange={(e) => setText(e.target.value)}
        />
      </div>
      <div className="flex items-center gap-3">
        <Button variant="primary" type="submit" disabled={busy}>
          {busy ? "Posting..." : "Comment"}
        </Button>
        {message && (
          <p role="status" className={`text-sm ${message.ok ? "text-green-700 dark:text-green-300" : "text-red-700 dark:text-red-300"}`}>
            {message.text}{" "}
            {message.ok && (
              <a href="/" target="_blank" className="underline underline-offset-2">
                Open the inbox ↗
              </a>
            )}
          </p>
        )}
      </div>
    </form>
  );
}
