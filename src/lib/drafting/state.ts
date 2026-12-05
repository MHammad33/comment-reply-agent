import type { CommentStatus, ProviderErrorKind } from "@/models";

// What a review card says about drafting. Derived from the queue fields;
// there is no extra status value. Null when there is nothing to say
// (drafted with no work in flight, approved, rejected).
export type DraftingState =
  | { state: "queued"; message: string }
  | { state: "drafting"; message: string }
  // The card adds the countdown ("retrying in 40 s") or the time it resumes, from `until`.
  | { state: "waiting"; message: string; until: string }
  | { state: "needs_attention"; message: string };

export type QueueFields = {
  status: CommentStatus;
  nextAttemptAt: Date | null;
  leaseUntil: Date | null;
  errorKind: ProviderErrorKind | null;
  lastError: string | null;
};

// Waits up to this long count as "a moment" (a per-minute rate limit).
const SHORT_WAIT_MS = 60_000;

// providerName: the server's provider, which every automatic retry uses.
// pausedUntil: the shared pause on that provider's key. A due comment waits for it too.
export function draftingState(
  c: QueueFields,
  now: Date,
  providerName: string,
  pausedUntil: Date | null = null,
): DraftingState | null {
  const undecided = c.status === "new" || c.status === "drafted";
  if (!undecided) return null;

  // A worker holds it: first draft, retry, or a Regenerate click.
  if (c.leaseUntil && c.leaseUntil > now) return { state: "drafting", message: "Drafting..." };
  if (c.status !== "new") return null;

  if (!c.nextAttemptAt) {
    return { state: "needs_attention", message: c.lastError ?? "Drafting stopped. Try again." };
  }
  if (c.nextAttemptAt <= now) {
    if (pausedUntil && pausedUntil > now) {
      const long = pausedUntil.getTime() - now.getTime() > SHORT_WAIT_MS;
      return { state: "waiting", message: long ? "Drafting is paused" : `Waiting for ${providerName}`, until: pausedUntil.toISOString() };
    }
    return { state: "queued", message: "Queued for a draft" };
  }

  const until = c.nextAttemptAt.toISOString();
  const long = c.nextAttemptAt.getTime() - now.getTime() > SHORT_WAIT_MS;
  return { state: "waiting", message: waitingMessage(c.errorKind, long, providerName), until };
}

function waitingMessage(kind: ProviderErrorKind | null, long: boolean, name: string): string {
  const Name = name.charAt(0).toUpperCase() + name.slice(1);
  switch (kind) {
    case "rate_limited":
      return long ? `${Name}'s usage limit is reached` : `Waiting for ${name}`;
    case "daily_cap":
      return "Today's AI limit is reached";
    case "provider_down":
      return `${Name} is not responding`;
    case "bad_output":
      return "The AI returned an unusable answer";
    default:
      return "Scheduled for a draft";
  }
}

// "40 s", "2 min", "1 h 5 min". Rounds up, so it never says 0 while waiting.
export function formatWait(ms: number): string {
  const s = Math.max(1, Math.ceil(ms / 1000));
  if (s < 60) return `${s} s`;
  const min = Math.ceil(s / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return min % 60 ? `${h} h ${min % 60} min` : `${h} h`;
}
