"use client";

import { formatAge } from "@/lib/inbox";
import { useNow } from "./clock";

// "12 min ago". Empty until the client clock starts, so hydration matches.
export function TimeAgo({ iso, className = "" }: { iso: string; className?: string }) {
  const now = useNow();
  const date = new Date(iso);
  const age = formatAge(Math.max(0, now - date.getTime()));
  return (
    <time dateTime={iso} title={date.toLocaleString()} className={className} suppressHydrationWarning>
      {now ? (age === "just now" ? age : `${age} ago`) : ""}
    </time>
  );
}
