"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// Approves a section's clean drafts one by one, through the same endpoint as
// the card button, so each gets its own undo window on its card.
export function ApproveAll({ replyIds }: { replyIds: string[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function approveAll() {
    setBusy(true);
    setError(null);
    let failed = 0;
    for (const id of replyIds) {
      const res = await fetch(`/api/replies/${id}/approve`, { method: "POST" });
      if (!res.ok) failed++;
    }
    setBusy(false);
    if (failed) setError(`${failed} could not be approved. They changed in the meantime.`);
    router.refresh();
  }

  return (
    <span className="ml-auto flex items-center gap-2 normal-case tracking-normal">
      {error && <span className="text-xs font-normal text-red-700 dark:text-red-300">{error}</span>}
      <button
        type="button"
        disabled={busy}
        onClick={approveAll}
        title="Drafts with no warning on them. Each can still be undone for a few seconds."
        className="rounded-md px-2 py-1 text-xs font-medium text-foreground hover:bg-zinc-100 disabled:opacity-50 dark:hover:bg-zinc-800"
      >
        {busy ? "Approving…" : `Approve ${replyIds.length} without warnings`}
      </button>
    </span>
  );
}
