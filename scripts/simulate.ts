import { config } from "dotenv";
config({ path: ".env.local", quiet: true });

import mongoose from "mongoose";
import { connectDb } from "../src/lib/db";
import { createComment } from "../src/lib/comments";
import { Post } from "../src/models";

// Usage: npm run simulate [-- --count N] [--every SECONDS]
// Inserts test comments one at a time, so the live feed can be watched.
// Does not draft them: run npm run draft afterwards to see drafting live too.

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`);
  const n = i >= 0 ? Number(process.argv[i + 1]) : fallback;
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

const SAMPLES: [string, string][] = [
  ["maya.roasts", "Is the grinder still in stock? I want to order one today."],
  ["ben_k", "Mine arrived with a cracked hopper. Who do I contact?"],
  ["luis.p", "How long does a pour-over kit take to ship?"],
  ["win_big_now", "FREE gift cards for the first 100 people, DM me"],
  ["chloe", "Do you have a version that works with 220V?"],
  ["sam.drip", "Adding the V60 bundle to my cart right now, is the sale still on?"],
  ["rachel_w", "Third time my order was delayed. Really disappointed."],
  ["follow4follow", "follow me and I follow back!! link in bio"],
];

async function main() {
  const count = Math.min(Math.floor(arg("count", 5)), 50);
  const everyMs = arg("every", 3) * 1000;

  await connectDb();
  const posts = await Post.find({}, { _id: 1, title: 1 }).lean();
  if (posts.length === 0) throw new Error("No posts found. Run npm run seed first.");

  console.log(`Adding ${count} comments, one every ${everyMs / 1000} s.`);
  for (let i = 0; i < count; i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, everyMs));
    const [authorName, text] = SAMPLES[i % SAMPLES.length];
    const post = posts[i % posts.length];
    const { id } = await createComment({ postId: String(post._id), authorName, text });
    console.log(`  added ${id}  ${authorName}: ${text}`);
  }
}

main()
  .catch((err) => {
    console.error("Simulate failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
