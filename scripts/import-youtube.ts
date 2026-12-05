import { config } from "dotenv";
config({ path: ".env.local", quiet: true });

import mongoose from "mongoose";
import { createYouTubeClient } from "../src/lib/youtube/client";
import { parseVideoId } from "../src/lib/youtube/map";
import { DEFAULT_MAX, HARD_MAX, importVideoComments } from "../src/lib/youtube/import";
import { resolveLlmConfig } from "../src/lib/ai/config";
import { drainQueue } from "../src/lib/drafting/drain";
import { describeDrain, logRun } from "./drainReport";

// Usage: npm run import:youtube -- <video URL or id> [--max N]
// Imports top-level comments as "new", then drafts them through the queue
// (waiting out short provider rate limits). Leave the review page open to watch.
// Re-running is safe: existing comments are never changed.

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const input = process.argv.slice(2).find((a, i, all) => !a.startsWith("--") && all[i - 1] !== "--max");
  if (!input) throw new Error("Usage: npm run import:youtube -- <video URL or id> [--max N]");

  const videoId = parseVideoId(input);
  if (!videoId) throw new Error(`"${input}" is not a YouTube video URL or id.`);

  const apiKey = process.env.YOUTUBE_API_KEY?.trim();
  if (!apiKey) throw new Error("Set YOUTUBE_API_KEY in .env.local.");

  const maxArg = Number(arg("max"));
  const max = Number.isInteger(maxArg) && maxArg > 0 ? Math.min(maxArg, HARD_MAX) : DEFAULT_MAX;

  console.log(`Importing up to ${max} comments from video ${videoId}...`);
  const r = await importVideoComments(createYouTubeClient(apiKey), videoId, { max });
  const skipped = Object.entries(r.skipped)
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${n} ${k.replace("_", " ")}`)
    .join(", ");

  console.log(`\n"${r.title}"`);
  console.log(
    `Fetched ${r.fetched}, inserted ${r.inserted}, already had ${r.existing}` +
      `${skipped ? `, skipped ${skipped}` : ""}. ${r.pages} page(s), ${r.quotaUnits} quota units` +
      `${r.stoppedEarly ? " (stopped at the first page with nothing new)" : ""}.`,
  );
  if (r.inserted === 0) return;

  // Drafts everything due, not only this import: older queued comments go first.
  const llm = resolveLlmConfig(null);
  console.log(`\nDrafting with ${llm.provider} (${llm.model})...`);
  const d = await drainQueue({ config: llm, onRun: logRun });
  console.log(`\n${describeDrain(d)}`);
}

main()
  .catch((err) => {
    console.error("Import failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
