// What happens after a posting attempt fails. Pure, so the table in the Day 6
// design is unit-tested as is.
//
// Only failures where the reply surely did not post are retried by
// themselves. Anything else stops for a person: the platforms have no
// idempotency key, so a blind retry could post the same reply twice in public.

export type PostingErrorKind =
  // Daily quota used up: try again after it resets.
  | "quota"
  // Too many requests: try again after retryAt.
  | "rate_limited"
  // The platform login expired or was revoked.
  | "auth"
  // The comment was deleted, or comments are off.
  | "gone"
  // Nothing reached the platform (e.g. no access token): safe to retry soon.
  | "not_sent"
  // The platform refused this reply for another reason (it did not post).
  | "rejected"
  // The author edited the comment after the reply was approved (not posted).
  | "edited";

export class PostingError extends Error {
  constructor(
    public readonly kind: PostingErrorKind,
    message: string,
    // When the platform said to try again, if it said.
    public readonly retryAt: Date | null = null,
  ) {
    super(message);
    this.name = "PostingError";
  }
}

// The comment changed since the reply was approved. Carries the new text so
// the queue can store it and draft again.
export class CommentEditedError extends PostingError {
  constructor(public readonly newText: string) {
    super("edited", "The comment was edited after the reply was approved.");
    this.name = "CommentEditedError";
  }
}

export type FailureOutcome =
  | { state: "pending"; nextAt: Date; error: string }
  | { state: "failed"; error: string };

const RATE_LIMIT_WAIT_MS = 60_000;
const NOT_SENT_WAIT_MS = 5 * 60_000;

const hhmm = (d: Date) => d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" });

export function failureOutcome(err: unknown, now: Date, platformName: string): FailureOutcome {
  if (!(err instanceof PostingError)) {
    // Timeout, 5xx, a dropped connection: it may have posted.
    return { state: "failed", error: `Not sure it was posted. Check ${platformName}, then Retry posting.` };
  }
  switch (err.kind) {
    case "quota": {
      const nextAt = err.retryAt ?? nextPacificMidnight(now);
      return { state: "pending", nextAt, error: `Waiting for ${platformName}'s daily quota, posting at ${hhmm(nextAt)} UTC.` };
    }
    case "rate_limited": {
      const nextAt = err.retryAt && err.retryAt > now ? err.retryAt : new Date(now.getTime() + RATE_LIMIT_WAIT_MS);
      return { state: "pending", nextAt, error: `${platformName} asked us to slow down. Posting again shortly.` };
    }
    case "auth":
      return { state: "failed", error: `${platformName} login expired. Reconnect it in Settings, then Retry posting.` };
    case "gone":
      return { state: "failed", error: `The comment is gone from ${platformName}.` };
    case "not_sent":
      return { state: "pending", nextAt: new Date(now.getTime() + NOT_SENT_WAIT_MS), error: `Could not reach ${platformName}. Trying again in a few minutes.` };
    case "rejected":
      return { state: "failed", error: `${platformName} refused the reply: ${err.message}` };
    case "edited":
      return { state: "failed", error: `The comment was edited on ${platformName}, so the reply was not posted.` };
  }
}

// YouTube's daily quota resets at midnight Pacific time.
export function nextPacificMidnight(now: Date): Date {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const midnightAsUtc = Date.UTC(get("year"), get("month") - 1, get("day") + 1);
  // Shift by Los Angeles' offset at that moment (-7 h or -8 h, daylight saving).
  const guess = midnightAsUtc - laOffsetMs(new Date(midnightAsUtc));
  return new Date(midnightAsUtc - laOffsetMs(new Date(guess)));
}

// Los Angeles wall-clock time minus UTC, in ms (negative).
function laOffsetMs(d: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(d);
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const wall = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return wall - Math.floor(d.getTime() / 1000) * 1000;
}
