import type { ProviderErrorKind } from "@/models/constants";

// How long a worker holds a comment. Longer than one LLM call with its SDK
// retry (2 x 20 s timeout), so a live worker never loses its lease.
export const LEASE_MS = 2 * 60_000;

// Waits after a provider outage: 1st, 2nd, 3rd failure. A 4th stops.
export const DOWN_BACKOFF_MS = [30_000, 2 * 60_000, 10 * 60_000];
// An unusable answer is retried once, 30 s later.
export const BAD_OUTPUT_RETRY_MS = 30_000;
// A provider rate limit or our daily cap with no wait given.
const DEFAULT_WAIT_MS = 10_000;

export type Outcome = {
  // Null: stop retrying, a person has to act ("Needs attention").
  nextAttemptAt: Date | null;
  // Failures in a row that count toward stopping. Rate limits never count:
  // they always clear by themselves.
  failures: number;
};

// What to do after a failed attempt. failuresBefore counts earlier failures
// in a row (0 after a success or a click on "Draft reply").
export function afterFailure(
  kind: ProviderErrorKind,
  retryAfterMs: number | null,
  failuresBefore: number,
  now: Date,
): Outcome {
  const at = (ms: number) => new Date(now.getTime() + ms);
  switch (kind) {
    case "rate_limited":
    case "daily_cap":
      return { nextAttemptAt: at(retryAfterMs ?? DEFAULT_WAIT_MS), failures: failuresBefore };
    case "provider_down": {
      const failures = failuresBefore + 1;
      const wait = DOWN_BACKOFF_MS[failures - 1];
      return { nextAttemptAt: wait === undefined ? null : at(wait), failures };
    }
    case "bad_output": {
      const failures = failuresBefore + 1;
      return { nextAttemptAt: failures === 1 ? at(BAD_OUTPUT_RETRY_MS) : null, failures };
    }
    case "bad_key":
      return { nextAttemptAt: null, failures: failuresBefore + 1 };
  }
}
