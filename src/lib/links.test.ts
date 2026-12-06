import { afterEach, describe, expect, it, vi } from "vitest";
import { appBaseUrl, hasLinkPlaceholder, lengthWithLinks, newSlug, publicBaseUrlProblem, shortUrl } from "./links";

describe("newSlug", () => {
  it("is 8 base62 characters", () => {
    for (let i = 0; i < 1000; i++) expect(newSlug()).toMatch(/^[A-Za-z0-9]{8}$/);
  });

  it("does not repeat across 10,000 slugs", () => {
    const seen = new Set(Array.from({ length: 10_000 }, newSlug));
    expect(seen.size).toBe(10_000);
  });
});

describe("base URL and short links", () => {
  it("uses APP_BASE_URL without trailing slashes", () => {
    process.env.APP_BASE_URL = "https://demo.example.com//";
    expect(appBaseUrl()).toBe("https://demo.example.com");
    expect(shortUrl("AbC12345")).toBe("https://demo.example.com/r/AbC12345");
    process.env.APP_BASE_URL = "http://localhost:3000";
  });

  it("falls back to localhost when unset", () => {
    const saved = process.env.APP_BASE_URL;
    delete process.env.APP_BASE_URL;
    expect(appBaseUrl()).toBe("http://localhost:3000");
    process.env.APP_BASE_URL = saved;
  });
});

describe("publicBaseUrlProblem", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("never blocks outside production", () => {
    vi.stubEnv("APP_BASE_URL", "");
    expect(publicBaseUrlProblem()).toBeNull();
  });

  it("blocks a missing or local base URL in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_BASE_URL", "");
    expect(publicBaseUrlProblem()).toMatch(/not set/);
    for (const local of ["http://localhost:3000", "http://127.0.0.1:8080/", "http://0.0.0.0:8080"]) {
      vi.stubEnv("APP_BASE_URL", local);
      expect(publicBaseUrlProblem()).toMatch(/nobody outside/);
    }
  });

  it("accepts a public URL in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_BASE_URL", "https://comment-reply-agent-123456789.europe-west1.run.app");
    expect(publicBaseUrlProblem()).toBeNull();
    vi.stubEnv("APP_BASE_URL", "https://localhost.example.com");
    expect(publicBaseUrlProblem()).toBeNull();
  });
});

describe("lengthWithLinks", () => {
  it("counts each placeholder as a full short URL", () => {
    const url = shortUrl("AAAAAAAA");
    const text = "Buy here: {{link}} or {{link}}";
    expect(lengthWithLinks(text)).toBe(text.split("{{link}}").join(url).length);
  });

  it("is the plain length without a placeholder", () => {
    expect(lengthWithLinks("no link here")).toBe(12);
    expect(hasLinkPlaceholder("no link here")).toBe(false);
  });
});
