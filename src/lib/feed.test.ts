import { describe, expect, it } from "vitest";
import { MAX_REPLAY_MS, startCursor } from "./feed";

const now = new Date("2026-12-03T12:00:00.000Z");

describe("startCursor", () => {
  it("starts at now without a Last-Event-ID", () => {
    expect(startCursor(null, now)).toEqual(now);
  });

  it("resumes from a recent id", () => {
    expect(startCursor("2026-12-03T11:59:00.000Z", now).toISOString()).toBe("2026-12-03T11:59:00.000Z");
  });

  it("accepts the old iso_objectId form", () => {
    expect(startCursor("2026-12-03T11:59:00.000Z_6b1161eaa6b29197cd8aa718", now).toISOString()).toBe(
      "2026-12-03T11:59:00.000Z",
    );
  });

  it("clamps very old ids to the replay window", () => {
    expect(startCursor("2020-01-01T00:00:00.000Z", now).getTime()).toBe(now.getTime() - MAX_REPLAY_MS);
  });

  it("clamps future ids to now", () => {
    expect(startCursor("2030-01-01T00:00:00.000Z", now)).toEqual(now);
  });

  it("ignores garbage", () => {
    expect(startCursor("garbage", now)).toEqual(now);
  });
});
