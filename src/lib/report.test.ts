import { describe, expect, it } from "vitest";
import { formatDuration, median, summarize } from "./report";

const MIN = 60_000;

describe("median", () => {
  it("handles empty, odd and even counts, unsorted", () => {
    expect(median([])).toBeNull();
    expect(median([5])).toBe(5);
    expect(median([9, 1, 5])).toBe(5);
    expect(median([10, 2, 4, 8])).toBe(6);
  });
});

describe("summarize", () => {
  it("computes the tiles and the buyer line", () => {
    const r = summarize({
      sent: [
        { label: "wants_to_buy", waitMs: 4 * MIN },
        { label: "wants_to_buy", waitMs: 10 * MIN },
        { label: "question", waitMs: 30 * MIN },
        { label: "complaint", waitMs: 60 * MIN },
        { label: null, waitMs: 2 * MIN },
      ],
      approved: 6,
      edited: 2,
      clicks: 7,
    });
    expect(r).toEqual({
      repliesSent: 5,
      medianReplyMs: 10 * MIN,
      clicks: 7,
      withoutEdits: 0.75,
      buyersAnswered: 2,
      medianBuyerReplyMs: 7 * MIN,
    });
  });

  it("shows nothing it cannot compute", () => {
    expect(summarize({ sent: [], approved: 0, edited: 0, clicks: 0 })).toEqual({
      repliesSent: 0,
      medianReplyMs: null,
      clicks: 0,
      withoutEdits: null,
      buyersAnswered: 0,
      medianBuyerReplyMs: null,
    });
  });
});

describe("formatDuration", () => {
  it("reads naturally, rounded down", () => {
    expect(formatDuration(45_000)).toBe("45 s");
    expect(formatDuration(12 * MIN + 59_000)).toBe("12 min");
    expect(formatDuration(3 * 60 * MIN)).toBe("3 h");
    expect(formatDuration(3 * 60 * MIN + 5 * MIN)).toBe("3 h 5 min");
    expect(formatDuration(52 * 60 * MIN)).toBe("2 d 4 h");
    expect(formatDuration(48 * 60 * MIN)).toBe("2 d");
  });
});
