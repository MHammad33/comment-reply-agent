import OpenAI from "openai";
// LengthFinishReasonError is not re-exported from the package root.
import { LengthFinishReasonError } from "openai/core/error";
import { describe, expect, it } from "vitest";
import { DEFAULT_RETRY_MS, ProviderError, parseDuration, parseRetryAfter, toProviderError } from "./errors";
import { dailyCapReached, msUntilNextUtcDay } from "./usageCap";

// Real Groq text from the Dec 4 run, account id already redacted.
const GROQ_TPM =
  "Groq error 429: 429 Rate limit reached for model `openai/gpt-oss-20b` in organization `[account]` service tier `on_demand` " +
  "on tokens per minute (TPM): Limit 8000, Used 6893, Requested 1433. Please try again in 2.445s. Need more tokens?";

const headers = (h: Record<string, string>) => new Headers(h);
const apiError = (status: number, h: Record<string, string> = {}, message = "boom") =>
  OpenAI.APIError.generate(status, { message }, message, headers(h));

describe("parseDuration", () => {
  it.each([
    ["2.445s", 2445],
    ["397.499999ms", 397.499999],
    ["7m12.5s", 432_500],
    ["1h2m3s", 3_723_000],
    ["45s", 45_000],
  ])("%s", (text, ms) => {
    expect(parseDuration(text)).toBeCloseTo(ms);
  });

  it("rejects text that is not a duration", () => {
    expect(parseDuration("")).toBeNull();
    expect(parseDuration("soon")).toBeNull();
  });
});

describe("parseRetryAfter", () => {
  it("prefers retry-after-ms, then retry-after, then the message", () => {
    expect(parseRetryAfter(headers({ "retry-after-ms": "1500", "retry-after": "9" }), GROQ_TPM)).toBe(1500);
    expect(parseRetryAfter(headers({ "retry-after": "9" }), GROQ_TPM)).toBe(9000);
    expect(parseRetryAfter(headers({}), GROQ_TPM)).toBe(2445);
  });

  it("reads retry-after as an HTTP date", () => {
    const now = Date.parse("2026-12-04T12:00:00Z");
    expect(parseRetryAfter(headers({ "retry-after": "Fri, 04 Dec 2026 12:00:30 GMT" }), "", now)).toBe(30_000);
  });

  it("reads Groq's daily limit text in minutes", () => {
    expect(parseRetryAfter(undefined, "Limit 200000 per day. Please try again in 7m12.5s.")).toBe(432_500);
  });

  it("returns null when nothing says how long, and caps silly values at 24 h", () => {
    expect(parseRetryAfter(headers({}), "Too many requests")).toBeNull();
    expect(parseRetryAfter(headers({ "retry-after": "99999999" }), "")).toBe(24 * 3_600_000);
  });
});

describe("daily cap", () => {
  it("lifts at the next UTC midnight", () => {
    const now = new Date("2026-12-04T23:00:00Z");
    expect(msUntilNextUtcDay(now)).toBe(3_600_000);
    expect(dailyCapReached(200, now)).toMatchObject({ kind: "daily_cap", status: 429, retryAfterMs: 3_600_000 });
  });
});

describe("toProviderError", () => {
  const map = (err: unknown, raw = "boom") => toProviderError("Groq", err, raw);

  it("turns a 429 into a short rate limit with Groq's wait and a 429 status", () => {
    const e = map(apiError(429), GROQ_TPM);
    expect(e).toBeInstanceOf(ProviderError);
    expect(e).toMatchObject({ kind: "rate_limited", status: 429, retryAfterMs: 2445 });
    expect(e.message).toBe("Groq is rate-limiting this key. Try again in 3 s.");
  });

  it("words a long rate limit as a usage limit", () => {
    const e = map(apiError(429, { "retry-after": "3600" }));
    expect(e.retryAfterMs).toBe(3_600_000);
    expect(e.message).toBe("Groq's usage limit for this key is reached. Try again in about 1 h.");
    expect(map(apiError(429), "Please try again in 7m12.5s.").message).toMatch(/about 8 min\.$/);
  });

  it("uses the default wait when a 429 gives none", () => {
    expect(map(apiError(429)).retryAfterMs).toBe(DEFAULT_RETRY_MS);
  });

  it.each([401, 403])("treats %i as a bad key that waiting will not fix", (status) => {
    expect(map(apiError(status))).toMatchObject({ kind: "bad_key", status: 401, retryAfterMs: null });
  });

  it("treats 404 (unknown model) as a config problem, not an outage", () => {
    expect(map(apiError(404)).kind).toBe("bad_key");
  });

  it.each([500, 503, 408])("treats %i as the provider being down", (status) => {
    expect(map(apiError(status))).toMatchObject({ kind: "provider_down", status: 502 });
  });

  it("treats network errors and timeouts as the provider being down", () => {
    expect(map(new OpenAI.APIConnectionError({ message: "ECONNRESET" })).kind).toBe("provider_down");
    expect(map(new OpenAI.APIConnectionTimeoutError()).kind).toBe("provider_down");
  });

  it("treats a cut-off or unreadable answer as bad output", () => {
    expect(map(new LengthFinishReasonError())).toMatchObject({ kind: "bad_output", status: 502 });
    expect(map(new SyntaxError("Unexpected token } in JSON")).kind).toBe("bad_output");
  });

  it("never puts the raw provider text in the message", () => {
    expect(map(apiError(429), GROQ_TPM).message).not.toMatch(/organization|TPM|gpt-oss/);
  });
});
