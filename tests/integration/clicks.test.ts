import { describe, expect, it } from "vitest";
import { GET } from "@/app/r/[slug]/route";
import { approveReply } from "@/lib/drafts";
import { getClickStats } from "@/lib/clicks";
import { Click, Link } from "@/models";
import { draftedComment, seedBrandAndPost, setupTestDb } from "./db";

setupTestDb();

const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0 Safari/537.36";
const SLACK = "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)";

function open(slug: string, userAgent: string | null) {
  const headers = userAgent ? { "user-agent": userAgent } : undefined;
  return GET(new Request(`http://localhost:3000/r/${slug}`, { headers }), {
    params: Promise.resolve({ slug }),
  } as Parameters<typeof GET>[1]);
}

async function approvedLink() {
  const { post } = await seedBrandAndPost();
  const { replyId } = await draftedComment(post._id);
  await approveReply(replyId);
  const link = (await Link.findOne().lean())!;
  return { post, link };
}

describe("GET /r/[slug]", () => {
  it("redirects with 302 and no-store, and records a human click", async () => {
    const { post, link } = await approvedLink();
    const res = await open(link.slug, CHROME);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://example.com/shop");
    expect(res.headers.get("cache-control")).toBe("no-store");

    const clicks = await Click.find().lean();
    expect(clicks).toHaveLength(1);
    expect(clicks[0]).toMatchObject({ label: "wants_to_buy", isBot: false });
    expect(String(clicks[0].postId)).toBe(String(post._id));
    expect(clicks[0]).not.toHaveProperty("ip");
  });

  it("stores preview bots and empty user agents as bots, still redirecting", async () => {
    const { link } = await approvedLink();
    expect((await open(link.slug, SLACK)).status).toBe(302);
    expect((await open(link.slug, null)).status).toBe(302);
    expect(await Click.countDocuments({ isBot: true })).toBe(2);
  });

  it("returns 404 for unknown and malformed slugs without storing clicks", async () => {
    await approvedLink();
    expect((await open("zzzzzzzz", CHROME)).status).toBe(404);
    expect((await open("../../etc", CHROME)).status).toBe(404);
    expect(await Click.countDocuments()).toBe(0);
  });
});

describe("getClickStats", () => {
  it("counts human clicks by label and post, and bots separately", async () => {
    const { link } = await approvedLink();
    await open(link.slug, CHROME);
    await open(link.slug, CHROME);
    await open(link.slug, SLACK);

    const stats = await getClickStats();
    expect(stats).toMatchObject({ humanClicks: 2, botClicks: 1, linksCreated: 1 });
    expect(stats.byLabel).toEqual([{ label: "wants_to_buy", clicks: 2 }]);
    expect(stats.byPost).toEqual([expect.objectContaining({ title: "Meet the S2 grinder", clicks: 2 })]);
    expect(stats.recentLinks[0]).toMatchObject({ slug: link.slug, clicks: 2 });
    expect(stats.recentLinks[0].lastClickAt).not.toBeNull();
  });

  it("is all zeros with no data", async () => {
    expect(await getClickStats()).toMatchObject({ humanClicks: 0, botClicks: 0, linksCreated: 0, byLabel: [], byPost: [] });
  });
});
