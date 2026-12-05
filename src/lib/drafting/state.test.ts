import { describe, expect, it } from "vitest";
import { draftingState, formatWait, type QueueFields } from "./state";

const NOW = new Date("2026-12-04T12:00:00Z");
const at = (ms: number) => new Date(NOW.getTime() + ms);
const base: QueueFields = { status: "new", nextAttemptAt: NOW, leaseUntil: null, errorKind: null, lastError: null };
const state = (c: Partial<QueueFields>) => draftingState({ ...base, ...c }, NOW, "Groq");

describe("draftingState", () => {
  it("is queued when due and free", () => {
    expect(state({})).toEqual({ state: "queued", message: "Queued for a draft" });
    expect(state({ leaseUntil: at(-1) })).toMatchObject({ state: "queued" }); // expired lease
  });

  it("waits for the shared provider pause when due", () => {
    const due = { ...base };
    expect(draftingState(due, NOW, "Groq", at(20_000))).toEqual({
      state: "waiting", message: "Waiting for Groq", until: at(20_000).toISOString(),
    });
    expect(draftingState(due, NOW, "Groq", at(5 * 3600_000))).toMatchObject({ state: "waiting", message: "Drafting is paused" });
    expect(draftingState(due, NOW, "Groq", at(-1))).toMatchObject({ state: "queued" }); // pause is over
  });

  it("is drafting while a lease is held, also for a Regenerate on a drafted comment", () => {
    expect(state({ leaseUntil: at(60_000) })).toEqual({ state: "drafting", message: "Drafting..." });
    expect(state({ status: "drafted", nextAttemptAt: null, leaseUntil: at(1) })).toMatchObject({ state: "drafting" });
  });

  it("is waiting with the time to show, worded by error kind", () => {
    expect(state({ nextAttemptAt: at(40_000), errorKind: "rate_limited" })).toEqual({
      state: "waiting", message: "Waiting for Groq", until: at(40_000).toISOString(),
    });
    expect(state({ nextAttemptAt: at(7 * 60_000), errorKind: "rate_limited" })!.message).toBe("Groq's usage limit is reached");
    expect(state({ nextAttemptAt: at(3600_000), errorKind: "daily_cap" })!.message).toBe("Today's AI limit is reached");
    expect(state({ nextAttemptAt: at(120_000), errorKind: "provider_down" })!.message).toBe("Groq is not responding");
    expect(state({ nextAttemptAt: at(30_000), errorKind: "bad_output" })!.message).toBe("The AI returned an unusable answer");
  });

  it("needs attention when retries stopped, with the plain message", () => {
    const msg = "Groq rejected the API key. Check Settings.";
    expect(state({ nextAttemptAt: null, errorKind: "bad_key", lastError: msg })).toEqual({ state: "needs_attention", message: msg });
    expect(state({ nextAttemptAt: null })).toMatchObject({ state: "needs_attention" });
  });

  it("says nothing for drafted, approved and rejected comments with no work in flight", () => {
    expect(state({ status: "drafted", nextAttemptAt: null })).toBeNull();
    expect(state({ status: "approved", leaseUntil: at(60_000) })).toBeNull();
    expect(state({ status: "rejected" })).toBeNull();
  });
});

describe("formatWait", () => {
  it.each([
    [0, "1 s"], [400, "1 s"], [40_000, "40 s"], [59_001, "1 min"], [60_000, "1 min"],
    [90_000, "2 min"], [3_600_000, "1 h"], [3_900_000, "1 h 5 min"],
  ])("%i ms -> %s", (ms, text) => expect(formatWait(ms)).toBe(text));
});
