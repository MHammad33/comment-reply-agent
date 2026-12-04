import { afterEach, describe, expect, it } from "vitest";
import { reserveServerKeyCall, serverKeyCallsToday } from "@/lib/ai/usageCap";
import { setupTestDb } from "./db";

setupTestDb();

afterEach(() => {
  delete process.env.LLM_DAILY_CAP;
});

describe("daily cap on the server key", () => {
  it("lets exactly the cap through under parallel calls", async () => {
    process.env.LLM_DAILY_CAP = "2";
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => reserveServerKeyCall()));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    for (const r of results.filter((r) => r.status === "rejected")) {
      expect((r as PromiseRejectedResult).reason).toMatchObject({ status: 429, kind: "daily_cap" });
    }
    expect(await serverKeyCallsToday()).toBe(2);
  });
});
