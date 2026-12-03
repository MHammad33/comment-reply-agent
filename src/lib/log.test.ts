import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { createLogger, errInfo } from "./log";

function capture() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _enc, done) {
      lines.push(...String(chunk).split("\n").filter(Boolean));
      done();
    },
  });
  return { logger: createLogger(stream, "info"), lines: () => lines.map((l) => JSON.parse(l)) };
}

describe("logger", () => {
  it("writes one JSON object with severity and message", () => {
    const { logger, lines } = capture();
    logger.warn({ event: "llm.call", latencyMs: 12 }, "LLM call failed");
    const [line] = lines();
    expect(line).toMatchObject({ severity: "WARNING", message: "LLM call failed", event: "llm.call", latencyMs: 12 });
    expect(line.time).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(line).not.toHaveProperty("level");
    expect(line).not.toHaveProperty("pid");
  });

  it("redacts keys even if one is logged by mistake", () => {
    const { logger, lines } = capture();
    logger.info({ apiKey: "sk-live-secret", config: { apiKey: "gsk_secret" }, headers: { cookie: "llm_settings=x" } }, "oops");
    const text = JSON.stringify(lines());
    expect(text).not.toContain("sk-live-secret");
    expect(text).not.toContain("gsk_secret");
    expect(text).not.toContain("llm_settings=x");
  });

  it("maps errors to name and message only", () => {
    expect(errInfo(new TypeError("bad"))).toEqual({ name: "TypeError", message: "bad" });
    expect(errInfo("plain")).toEqual({ name: "Error", message: "plain" });
  });
});
