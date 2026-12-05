import { describe, expect, it } from "vitest";
import { brandUpdateSchema, isHttpUrl } from "./brand";

const base = { voice: "Warm and short, coffee friendly.", facts: "", signOff: "- Team" };

describe("product URL", () => {
  it.each(["https://example.com/shop", "http://localhost:3000/x"])("accepts %s", (url) => {
    expect(isHttpUrl(url)).toBe(true);
    expect(brandUpdateSchema.safeParse({ ...base, productUrl: url }).success).toBe(true);
  });

  it.each(["javascript:alert(1)", "/shop", "ftp://example.com", "data:text/html,hi", "example.com"])("rejects %s", (url) => {
    expect(brandUpdateSchema.safeParse({ ...base, productUrl: url }).success).toBe(false);
  });

  it("allows an empty URL (links are then refused at approval)", () => {
    expect(brandUpdateSchema.safeParse({ ...base, productUrl: "" }).success).toBe(true);
  });
});
