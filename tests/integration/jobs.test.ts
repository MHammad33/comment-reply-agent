import { afterEach, describe, expect, it } from "vitest";
import { POST } from "@/app/api/jobs/draft/route";
import { isJobAuthorized } from "@/lib/drafting/jobAuth";
import { Comment } from "@/models";
import { seedBrandAndPost, setupTestDb } from "./db";

setupTestDb();

const SECRET = "job-secret-for-tests";

afterEach(() => {
  delete process.env.JOB_SECRET;
});

const call = (secret?: string) =>
  POST(new Request("http://localhost/api/jobs/draft", { method: "POST", headers: secret ? { "x-job-secret": secret } : {} }));

async function oneNewComment() {
  const { post } = await seedBrandAndPost();
  await Comment.create({
    postId: post._id, platform: "fake", externalId: "job-1", authorName: "viewer",
    text: "What grind size for a V60?", publishedAt: new Date(),
  });
}

describe("POST /api/jobs/draft", () => {
  it("is closed when JOB_SECRET is not set, whatever the header says", async () => {
    await oneNewComment();
    for (const header of [undefined, "", "anything"]) {
      const res = await call(header);
      expect(res.status).toBe(401);
    }
    expect(await Comment.countDocuments({ status: "new" })).toBe(1);
  });

  it("answers 401 without the header or with a wrong one", async () => {
    process.env.JOB_SECRET = SECRET;
    await oneNewComment();
    expect((await call()).status).toBe(401);
    expect((await call("wrong")).status).toBe(401);
    expect(await (await call(SECRET.slice(0, -1))).json()).toEqual({ error: "Unauthorized" });
    expect(await Comment.countDocuments({ status: "new" })).toBe(1);
  });

  it("drafts due comments with the right secret and reports the run", async () => {
    process.env.JOB_SECRET = SECRET;
    await oneNewComment();
    const res = await call(SECRET);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ drafted: 1, failed: 0, pausedUntil: null, remaining: 0, badKey: false });
    expect(await Comment.countDocuments({ status: "drafted" })).toBe(1);
  });
});

describe("isJobAuthorized", () => {
  it("needs both a secret and a matching header", () => {
    expect(isJobAuthorized("s", "s")).toBe(true);
    expect(isJobAuthorized("s", "t")).toBe(false);
    expect(isJobAuthorized("s", "s ")).toBe(false);
    expect(isJobAuthorized(null, "s")).toBe(false);
    expect(isJobAuthorized("s", undefined)).toBe(false);
    expect(isJobAuthorized("", "")).toBe(false);
  });
});
