import { describe, expect, it } from "vitest";
import { PostingError, failureOutcome, nextPacificMidnight } from "./outcome";

const now = new Date("2026-12-05T20:00:00Z");

describe("posting failure outcomes", () => {
  it("waits for the quota reset, then retries", () => {
    const o = failureOutcome(new PostingError("quota", "quotaExceeded"), now, "YouTube");
    expect(o).toEqual({
      state: "pending",
      nextAt: new Date("2026-12-06T08:00:00Z"),
      error: "Waiting for YouTube's daily quota, posting at 08:00 UTC.",
    });
  });

  it("retries a rate limit after retry-after, or a minute without one", () => {
    const at = new Date(now.getTime() + 30_000);
    expect(failureOutcome(new PostingError("rate_limited", "429", at), now, "YouTube")).toMatchObject({ state: "pending", nextAt: at });
    expect(failureOutcome(new PostingError("rate_limited", "429"), now, "YouTube")).toMatchObject({
      state: "pending",
      nextAt: new Date(now.getTime() + 60_000),
    });
  });

  it("stops on an expired login and a deleted comment", () => {
    expect(failureOutcome(new PostingError("auth", "invalid_grant"), now, "YouTube")).toEqual({
      state: "failed",
      error: "YouTube login expired. Run npm run youtube:connect, then Retry posting.",
    });
    expect(failureOutcome(new PostingError("gone", "404"), now, "YouTube")).toEqual({
      state: "failed",
      error: "The comment is gone from YouTube.",
    });
  });

  it("retries soon when nothing was sent, and stops on a refusal with the reason", () => {
    expect(failureOutcome(new PostingError("not_sent", "token"), now, "YouTube")).toEqual({
      state: "pending",
      nextAt: new Date(now.getTime() + 5 * 60_000),
      error: "Could not reach YouTube. Trying again in a few minutes.",
    });
    expect(failureOutcome(new PostingError("rejected", "The comment is too long."), now, "YouTube")).toEqual({
      state: "failed",
      error: "YouTube refused the reply: The comment is too long.",
    });
  });

  it("never retries an unknown failure by itself: it may have posted", () => {
    for (const err of [new Error("socket hang up"), new Error("500"), "weird"]) {
      expect(failureOutcome(err, now, "YouTube")).toEqual({
        state: "failed",
        error: "Not sure it was posted. Check YouTube, then Retry posting.",
      });
    }
  });
});

describe("nextPacificMidnight", () => {
  it("handles standard and daylight time", () => {
    expect(nextPacificMidnight(new Date("2026-12-05T20:00:00Z"))).toEqual(new Date("2026-12-06T08:00:00Z"));
    expect(nextPacificMidnight(new Date("2026-07-01T12:00:00Z"))).toEqual(new Date("2026-07-02T07:00:00Z"));
  });

  it("is the next midnight, not today's, just after midnight Pacific", () => {
    expect(nextPacificMidnight(new Date("2026-12-06T08:00:01Z"))).toEqual(new Date("2026-12-07T08:00:00Z"));
    // 23:59 Pacific on Dec 5 is 07:59 UTC on Dec 6.
    expect(nextPacificMidnight(new Date("2026-12-06T07:59:00Z"))).toEqual(new Date("2026-12-06T08:00:00Z"));
  });

  it("crosses the daylight saving change (Nov 1, 2026)", () => {
    // Oct 31 noon PDT -> midnight Nov 1 is still PDT (UTC-7).
    expect(nextPacificMidnight(new Date("2026-10-31T19:00:00Z"))).toEqual(new Date("2026-11-01T07:00:00Z"));
    // Nov 1 noon PST -> midnight Nov 2 PST (UTC-8).
    expect(nextPacificMidnight(new Date("2026-11-01T20:00:00Z"))).toEqual(new Date("2026-11-02T08:00:00Z"));
  });
});
