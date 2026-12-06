"use client";

import { useEffect } from "react";

// Keyboard review, without per-card state: rows are <li data-row tabIndex=-1>
// and each card's buttons carry data-key. j/k move between rows, a approve,
// e edit, x reject, r draft again, u undo. Typing in a field is left alone.
const MOVE: Record<string, 1 | -1> = { j: 1, k: -1, ArrowDown: 1, ArrowUp: -1 };

export function InboxKeys() {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable=true]")) return;

      // Only rows that are on screen: not inside a closed <details>.
      const rows = [...document.querySelectorAll<HTMLElement>("li[data-row]")].filter((r) => r.offsetParent !== null);
      const current = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>("li[data-row]") ?? null;

      const step = MOVE[e.key];
      if (step && (e.key.length === 1 || current)) {
        e.preventDefault();
        const i = current ? rows.indexOf(current) : -1;
        const next = rows[Math.min(rows.length - 1, Math.max(0, i + step))];
        next?.focus();
        next?.scrollIntoView({ block: "nearest", behavior: "smooth" });
        return;
      }
      if (!current) return;
      const button = current.querySelector<HTMLButtonElement>(`button[data-key="${e.key}"]:not(:disabled)`);
      if (!button) return;
      e.preventDefault();
      button.click();
      // After a decision the row may move: keep the place by focusing the next one.
      if (e.key === "a" || e.key === "x") {
        const i = rows.indexOf(current);
        (rows[i + 1] ?? rows[i - 1])?.focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <p className="mt-2 hidden text-xs text-muted md:block">
      Keys: <Kbd>j</Kbd> <Kbd>k</Kbd> move · <Kbd>a</Kbd> approve · <Kbd>e</Kbd> edit · <Kbd>x</Kbd> reject · <Kbd>r</Kbd> draft
      again · <Kbd>u</Kbd> undo
    </p>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded border border-border bg-surface px-1 font-mono text-[11px]">{children}</kbd>;
}
