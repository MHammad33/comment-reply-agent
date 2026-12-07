import { existsSync, readFileSync } from "node:fs";
import mongoose, { type Types } from "mongoose";
import { parse } from "dotenv";
import { afterAll, beforeAll, beforeEach } from "vitest";
import { connectDb } from "@/lib/db";
import { Brand, ChannelConnection, Click, Comment, Link, Post, ProviderPause, RateCounter, Reply, UsageCounter, type Label } from "@/models";

const MODELS = [Brand, Post, Comment, Reply, Link, Click, UsageCounter, ProviderPause, RateCounter, ChannelConnection];

// The test database: MONGODB_URI_TEST from the environment, then .env.local,
// then the local Docker default. Its name must end in "-test", so a wrong
// setting can never empty the dev database.
export function testDbUri(): string {
  const fromFile = existsSync(".env.local") ? parse(readFileSync(".env.local")).MONGODB_URI_TEST : undefined;
  const uri = process.env.MONGODB_URI_TEST || fromFile || "mongodb://localhost:27017/comment-reply-agent-test";
  const name = new URL(uri).pathname.replace(/^\//, "");
  if (!name.endsWith("-test")) {
    throw new Error(`Refusing to run integration tests on database "${name}". MONGODB_URI_TEST must name a database ending in -test.`);
  }
  return uri;
}

// Connects once per file, empties every collection before each test.
export function setupTestDb() {
  beforeAll(async () => {
    process.env.MONGODB_URI = testDbUri();
    await connectDb();
    // Unique indexes are part of what the tests check, so make sure they exist.
    await Promise.all(MODELS.map((m) => m.init()));
  });

  beforeEach(async () => {
    await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
  });

  afterAll(async () => {
    await mongoose.disconnect();
    (globalThis as { mongoosePromise?: unknown }).mongoosePromise = undefined;
  });
}

export async function seedBrandAndPost(opts: { productUrl?: string } = {}) {
  const brand = await Brand.create({
    name: "Brewline",
    voice: "Warm, short, coffee friendly.",
    signOff: "- Brewline team",
    productUrl: opts.productUrl ?? "https://example.com/shop",
  });
  const post = await Post.create({
    brandId: brand._id,
    platform: "fake",
    externalId: "post-1",
    title: "Meet the S2 grinder",
    url: "https://example.com/posts/s2",
  });
  return { brand, post };
}

let n = 0;

// A labelled comment with a reply still in draft, as if the AI had run.
export async function draftedComment(
  postId: Types.ObjectId,
  opts: { label?: Label; draftText?: string | null; text?: string } = {},
) {
  n += 1;
  const comment = await Comment.create({
    postId,
    platform: "fake",
    externalId: `test-${n}-${Date.now()}`,
    authorName: `viewer${n}`,
    text: opts.text ?? "Where can I buy this?",
    status: "drafted",
    label: opts.label ?? "wants_to_buy",
    publishedAt: new Date(),
  });
  const reply = await Reply.create({
    commentId: comment._id,
    draftText: opts.draftText === undefined ? "Get it here: {{link}} - Brewline team" : opts.draftText,
    reason: "test",
    provider: "fake",
    model: "fake-rules-v1",
    keySource: "none",
    latencyMs: 1,
  });
  return { comment, reply, replyId: String(reply._id), commentId: String(comment._id) };
}
