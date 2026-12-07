"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { YouTubeStatus } from "@/lib/youtube/connection";
import { Button } from "../ui/Button";
import { TimeAgo } from "../ui/TimeAgo";

// Connect YouTube. Everyone sees which channel is connected; only the
// signed-in owner gets Connect, Import now and Disconnect.
export function YouTubeCard({ status, owner, notice }: { status: YouTubeStatus; owner: boolean; notice: { ok: boolean; text: string } | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(notice);
  const c = status.connected;

  async function act(url: string, ok: (data: { inserted?: number }) => string) {
    setBusy(true);
    setMessage(null);
    const res = await fetch(url, { method: "POST" });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    setMessage({ ok: res.ok, text: res.ok ? ok(data) : (data.error ?? `Request failed (${res.status})`) });
    router.refresh();
  }

  return (
    <div className="mt-4 space-y-3 text-[15px]">
      {c ? (
        <p className="rounded-xl bg-fill px-4 py-3" data-testid="youtube-connected">
          Connected to <strong>{c.channelTitle ?? c.channelId}</strong>
          {c.source === "env" ? " (set up with env vars)" : ""}. New comments from all its videos come into the inbox
          within a minute, with a reply drafted.
          {c.lastImportAt && (
            <span className="mt-1 block text-[13px] text-muted">
              Last import <TimeAgo iso={c.lastImportAt} />
              {c.lastImportError ? "" : `: ${c.lastImportInserted} new`}
            </span>
          )}
          {c.lastImportError && <span className="mt-1 block text-[13px] text-danger">Last import failed: {c.lastImportError}</span>}
        </p>
      ) : (
        <p className="rounded-xl bg-fill px-4 py-3" data-testid="youtube-not-connected">
          {status.configured ? "No channel connected yet." : `Not set up on this server (missing ${status.missing.join(", ")}).`}
        </p>
      )}

      {owner && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {!c && status.configured && (
            // A plain link: the browser must leave for Google's page.
            <a
              href="/api/youtube/connect"
              className="inline-flex min-h-11 items-center justify-center rounded-full bg-accent px-4 py-1.5 text-[15px] font-medium text-white shadow-sm transition hover:brightness-110 sm:min-h-9"
            >
              Connect YouTube
            </a>
          )}
          {c?.source === "settings" && (
            <>
              <Button variant="primary" disabled={busy} onClick={() => act("/api/youtube/import", (d) => `Imported ${d.inserted ?? 0} new comment${d.inserted === 1 ? "" : "s"}.`)}>
                Import now
              </Button>
              <Button disabled={busy} onClick={() => act("/api/youtube/disconnect", () => "YouTube disconnected.")}>
                Disconnect
              </Button>
            </>
          )}
        </div>
      )}
      {message && <p className={`text-sm ${message.ok ? "text-success" : "text-danger"}`}>{message.text}</p>}
    </div>
  );
}
