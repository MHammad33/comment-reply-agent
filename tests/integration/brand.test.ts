import { describe, expect, it } from "vitest";
import { PUT } from "@/app/api/settings/brand/route";
import { getBrand } from "@/lib/brand";
import { seedBrandAndPost, setupTestDb } from "./db";

setupTestDb();

const body = (facts: string) => ({
  voice: "Warm, short, coffee friendly.",
  facts,
  signOff: "- Brewline team",
  productUrl: "https://example.com/shop",
});

const put = (data: unknown) =>
  PUT(new Request("http://localhost/api/settings/brand", { method: "PUT", body: JSON.stringify(data), headers: { "Content-Type": "application/json" } }));

describe("brand facts in Settings", () => {
  it("are saved and read back, trimmed", async () => {
    await seedBrandAndPost();
    const facts = "We ship to the US and Canada.\nFree shipping on orders over $50.";

    const res = await put(body(`  ${facts}\n\n`));

    expect(res.status).toBe(200);
    expect((await res.json()).facts).toBe(facts);
    expect((await getBrand()).facts).toBe(facts);
  });

  it("can be cleared", async () => {
    await seedBrandAndPost();
    await put(body("Old fact."));
    expect((await put(body(""))).status).toBe(200);
    expect((await getBrand()).facts).toBe("");
  });

  it("reject more than 3,000 characters and keep the old facts", async () => {
    await seedBrandAndPost();
    await put(body("Old fact."));
    expect((await put(body("x".repeat(3001)))).status).toBe(400);
    expect((await getBrand()).facts).toBe("Old fact.");
  });

  it("are required in the update, so a missing field never wipes them silently", async () => {
    await seedBrandAndPost();
    await put(body("Old fact."));
    const withoutFacts: Partial<ReturnType<typeof body>> = body("");
    delete withoutFacts.facts;
    expect((await put(withoutFacts)).status).toBe(400);
    expect((await getBrand()).facts).toBe("Old fact.");
  });
});
