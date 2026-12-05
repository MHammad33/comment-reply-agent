import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { visitorKey } from "./rateLimit";

const h = (xff?: string) => new Headers(xff ? { "x-forwarded-for": xff } : {});

describe("visitorKey", () => {
  const old = process.env.KEY_ENCRYPTION_SECRET;
  beforeEach(() => {
    process.env.KEY_ENCRYPTION_SECRET = "x".repeat(32);
  });
  afterEach(() => {
    process.env.KEY_ENCRYPTION_SECRET = old;
  });

  it("never contains the IP, and is stable per IP", () => {
    const k = visitorKey(h("203.0.113.7"), "sandbox");
    expect(k).toMatch(/^sandbox:[A-Za-z0-9_-]{22}$/);
    expect(k).not.toContain("203.0.113.7");
    expect(visitorKey(h("203.0.113.7"), "sandbox")).toBe(k);
    expect(visitorKey(h("203.0.113.8"), "sandbox")).not.toBe(k);
  });

  it("uses the last hop, so a spoofed first entry does not change the key", () => {
    expect(visitorKey(h("1.1.1.1, 203.0.113.7"), "s")).toBe(visitorKey(h("203.0.113.7"), "s"));
    expect(visitorKey(h("9.9.9.9, 203.0.113.7"), "s")).toBe(visitorKey(h("1.1.1.1, 203.0.113.7"), "s"));
  });

  it("changes with the secret", () => {
    const a = visitorKey(h("203.0.113.7"), "s");
    process.env.KEY_ENCRYPTION_SECRET = "y".repeat(32);
    expect(visitorKey(h("203.0.113.7"), "s")).not.toBe(a);
  });

  it("falls back to one local key without the header", () => {
    expect(visitorKey(h(), "s")).toBe(visitorKey(h(), "s"));
  });
});
