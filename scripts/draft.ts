import { config } from "dotenv";
config({ path: ".env.local", quiet: true });

import mongoose from "mongoose";
import { resolveLlmConfig } from "../src/lib/ai/config";
import { drainQueue } from "../src/lib/drafting/drain";
import { describeDrain, logRun } from "./drainReport";

// Usage: npm run draft [-- --limit N] [--watch]
// Drafts every due "new" comment with the server's LLM settings, through the
// same queue as the app: one at a time, waiting out provider rate limits.
// --watch keeps running and drafts new or retry-due comments as they appear
// (the local stand-in for the scheduler that calls /api/jobs/draft).
// Already drafted comments are never sent again.

const HARD_MAX = 500; // safety net on attempts per run, whatever --limit says

function limitArg(): number {
  const i = process.argv.indexOf("--limit");
  const n = i >= 0 ? Number(process.argv[i + 1]) : HARD_MAX;
  return Number.isInteger(n) && n > 0 ? Math.min(n, HARD_MAX) : HARD_MAX;
}

async function main() {
  const watch = process.argv.includes("--watch");
  const llm = resolveLlmConfig(null);
  console.log(`Drafting with ${llm.provider} (${llm.model})${watch ? ", watching for new comments (Ctrl+C to stop)" : ""}.`);

  const r = await drainQueue({ config: llm, watch, maxComments: watch ? Infinity : limitArg(), onRun: logRun });
  console.log(`\n${describeDrain(r)}`);
  if (r.failed || r.stopped === "bad_key") process.exitCode = 1;
}

main()
  .catch((err) => {
    console.error("Draft run failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
