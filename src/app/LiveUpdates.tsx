"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

// Listens to the comment feed and re-renders the page from the server when
// something changes. Local state (an open edit box) survives the refresh.
export function LiveUpdates() {
  const router = useRouter();
  const [live, setLive] = useState(false);

  useEffect(() => {
    const source = new EventSource("/api/comments/stream");
    let pending: ReturnType<typeof setTimeout> | null = null;
    let lastRefresh = 0;

    // Refresh straight away on the first change, then at most once a second,
    // so a burst (like the draft script) causes a few refreshes, not dozens.
    function refresh() {
      lastRefresh = Date.now();
      router.refresh();
    }

    source.addEventListener("ready", () => setLive(true));
    source.addEventListener("comment", () => {
      if (pending) return;
      const wait = 1000 - (Date.now() - lastRefresh);
      if (wait <= 0) return refresh();
      pending = setTimeout(() => {
        pending = null;
        refresh();
      }, wait);
    });
    // Connection lost or the server ended the stream. EventSource retries by itself.
    source.onerror = () => setLive(false);

    return () => {
      if (pending) clearTimeout(pending);
      source.close();
    };
  }, [router]);

  return (
    <span className="flex items-center gap-1.5 text-xs text-muted" aria-live="polite">
      <span className={`inline-block h-2 w-2 rounded-full ${live ? "bg-success" : "bg-warning"}`} />
      <span className="sr-only sm:not-sr-only">{live ? "Live" : "Reconnecting"}</span>
    </span>
  );
}
