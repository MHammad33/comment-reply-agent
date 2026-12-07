"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "./Button";

// Check now: asks YouTube for the latest comments at once (POST
// /api/youtube/check), then reloads the inbox. Says what it found, unless
// `quiet` (the tour, whose status line already shows the last check).
export function CheckNow({ onDone, quiet = false }: { onDone?: () => void; quiet?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function check() {
    setBusy(true);
    setNote(null);
    const res = await fetch("/api/youtube/check", { method: "POST" }).catch(() => null);
    const body = await res?.json().catch(() => ({}));
    setBusy(false);
    if (!res?.ok) {
      setNote({ ok: false, text: body?.error ?? "Couldn't check. Try again." });
    } else {
      const n = (body.inserted ?? 0) + (body.edited ?? 0);
      setNote({ ok: true, text: n ? `${n} new` : "Up to date" });
      router.refresh();
      onDone?.();
    }
    setTimeout(() => setNote(null), 4000);
  }

  return (
    <span className="inline-flex items-center gap-2">
      <Button variant={quiet ? "ghost" : "secondary"} onClick={check} disabled={busy} data-testid="check-now">
        {busy ? "Checking…" : "Check now"}
      </Button>
      {note && (!quiet || !note.ok) && (
        <span role="status" className={`text-[13px] ${note.ok ? "text-muted" : "text-danger"}`}>
          {note.text}
        </span>
      )}
    </span>
  );
}
