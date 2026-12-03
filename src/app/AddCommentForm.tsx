"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type PostOption = { id: string; title: string };

const input = "mt-1 w-full rounded border border-zinc-400 bg-transparent p-2";
const button = "rounded border border-zinc-400 px-3 py-1 hover:bg-zinc-500/10 disabled:opacity-50";

// Posts a fake comment, as if someone commented on the platform.
export function AddCommentForm({ posts }: { posts: PostOption[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [postId, setPostId] = useState(posts[0]?.id ?? "");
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
    if (!res.ok) return setMessage({ ok: false, text: data.error ?? `Request failed (${res.status})` });
    setText("");
    setMessage({ ok: true, text: "Added. Drafting a reply in the background." });
    router.refresh();
  }

  if (!open) {
    return (
      <button className={`mt-4 text-sm ${button}`} onClick={() => setOpen(true)}>
        Add a test comment
      </button>
    );
  }

  return (
    <form onSubmit={submit} className="mt-4 space-y-3 rounded border border-zinc-300 p-4 text-sm">
      <label className="block">
        Post
        <select className={input} value={postId} onChange={(e) => setPostId(e.target.value)}>
          {posts.map((p) => (
            <option key={p.id} value={p.id} className="text-black">
              {p.title}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        Author
        <input className={input} value={authorName} maxLength={80} required onChange={(e) => setAuthorName(e.target.value)} />
      </label>
      <label className="block">
        Comment
        <textarea className={input} rows={2} value={text} maxLength={1000} required onChange={(e) => setText(e.target.value)} />
      </label>
      <div className="flex gap-2">
        <button className={button} disabled={busy} type="submit">
          Add comment
        </button>
        <button className={button} type="button" onClick={() => setOpen(false)}>
          Close
        </button>
      </div>
      {message && <p className={message.ok ? "text-green-700" : "text-red-700"}>{message.text}</p>}
    </form>
  );
}
