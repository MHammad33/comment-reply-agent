import { config } from "dotenv";
config({ path: ".env.local", quiet: true });

import mongoose from "mongoose";
import { resolveLlmConfig } from "../src/lib/ai/config";
import { drainQueue } from "../src/lib/drafting/drain";
import { connectDb } from "../src/lib/db";
import { Comment } from "../src/models";
import { describeDrain, logRun } from "./drainReport";

// Usage: npm run draft [-- --limit N] [--watch] [--redraft]
// Drafts every due "new" comment with the server's LLM settings, through the
// same queue as the app: one at a time, waiting out provider rate limits.
// --watch keeps running and drafts new or retry-due comments as they appear
// (the local stand-in for the scheduler that calls /api/jobs/tick).
// Already drafted comments are never sent again, unless --redraft: then every
// drafted comment nobody has decided on yet goes back in the queue first, so a
// prompt change reaches old drafts and labels. Approved and rejected ones stay.

const HARD_MAX = 500; // safety net on attempts per run, whatever --limit says

function limitArg(): number {
  const i = process.argv.indexOf("--limit");
  const n = i >= 0 ? Number(process.argv[i + 1]) : HARD_MAX;
  return Number.isInteger(n) && n > 0 ? Math.min(n, HARD_MAX) : HARD_MAX;
}

async function main() {
  const watch = process.argv.includes("--watch");
  if (process.argv.includes("--redraft")) {
    await connectDb();
    const r = await Comment.updateMany(
      { status: "drafted" },
      { $set: { status: "new", attempts: 0, nextAttemptAt: new Date(), errorKind: null, lastError: null } },
    );
    console.log(`Queued ${r.modifiedCount} undecided drafts to draft again.`);
  }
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
