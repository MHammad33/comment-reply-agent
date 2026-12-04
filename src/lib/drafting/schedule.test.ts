import { describe, expect, it } from "vitest";
import { afterFailure } from "./schedule";

const now = new Date("2026-12-05T12:00:00Z");
const plus = (ms: number) => new Date(now.getTime() + ms);

describe("afterFailure", () => {
  it("waits out a rate limit as long as the provider asks, without counting it", () => {
    expect(afterFailure("rate_limited", 6000, 2, now)).toEqual({ nextAttemptAt: plus(6000), failures: 2 });
    expect(afterFailure("rate_limited", null, 0, now)).toEqual({ nextAttemptAt: plus(10_000), failures: 0 });
  });

  it("waits for our daily cap to lift, without counting it", () => {
    expect(afterFailure("daily_cap", 3_600_000, 0, now)).toEqual({ nextAttemptAt: plus(3_600_000), failures: 0 });
  });

  it("backs off from an outage 30 s, 2 min, 10 min, then stops", () => {
    expect(afterFailure("provider_down", null, 0, now)).toEqual({ nextAttemptAt: plus(30_000), failures: 1 });
    expect(afterFailure("provider_down", null, 1, now)).toEqual({ nextAttemptAt: plus(120_000), failures: 2 });
    expect(afterFailure("provider_down", null, 2, now)).toEqual({ nextAttemptAt: plus(600_000), failures: 3 });
    expect(afterFailure("provider_down", null, 3, now)).toEqual({ nextAttemptAt: null, failures: 4 });
  });

  it("retries an unusable answer once", () => {
    expect(afterFailure("bad_output", null, 0, now)).toEqual({ nextAttemptAt: plus(30_000), failures: 1 });
    expect(afterFailure("bad_output", null, 1, now)).toEqual({ nextAttemptAt: null, failures: 2 });
  });

  it("stops at once on a bad key", () => {
    expect(afterFailure("bad_key", null, 0, now)).toEqual({ nextAttemptAt: null, failures: 1 });
  });
});
