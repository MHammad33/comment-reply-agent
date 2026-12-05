import { config } from "dotenv";
config({ path: ".env.local", quiet: true });

import mongoose from "mongoose";
import { runTick, watchedVideoIds, type TickResult } from "../src/lib/jobs/tick";

// Usage: npm run worker
// The local stand-in for Cloud Scheduler calling POST /api/jobs/tick: runs the
// same tick every 60 seconds (import watched videos every 5 minutes, post,
// draft) until Ctrl+C. Leave the inbox open to watch comments arrive.

const EVERY_MS = 60_000;

function line(r: TickResult): string {
  const parts: string[] = [];
  const inserted = r.imported.reduce((n, i) => n + i.inserted, 0);
  if (r.imported.length) parts.push(`imported ${inserted} new from ${r.imported.length} video(s)`);
  if (r.posted && (r.posted.posted || r.posted.failed || r.posted.waiting || r.posted.notPostable)) {
    parts.push(`posted ${r.posted.posted}` + (r.posted.failed ? `, ${r.posted.failed} failed` : "") + (r.posted.waiting ? `, ${r.posted.waiting} waiting` : "") + (r.posted.notPostable ? `, ${r.posted.notPostable} not postable` : ""));
  }
  if (r.drafted && (r.drafted.drafted || r.drafted.failed)) parts.push(`drafted ${r.drafted.drafted}` + (r.drafted.failed ? `, ${r.drafted.failed} failed` : ""));
  if (r.drafted?.pausedUntil) parts.push(`drafting paused until ${r.drafted.pausedUntil.toLocaleTimeString()}`);
  for (const e of r.errors) parts.push(`error: ${e}`);
  return parts.length ? parts.join("; ") : "nothing to do";
}

async function main() {
  const ids = watchedVideoIds();
  console.log(
    `Worker started: every ${EVERY_MS / 1000} s. ` +
      (ids.length ? `Watching ${ids.length} YouTube video(s): ${ids.join(", ")}.` : "No YOUTUBE_WATCH_VIDEO_IDS set: posting and drafting only.") +
      " Ctrl+C to stop.",
  );

  let stopping = false;
  let wake: (() => void) | null = null;
  process.on("SIGINT", () => {
    if (stopping) process.exit(1);
    stopping = true;
    console.log("\nStopping after this run...");
    wake?.();
  });

  while (!stopping) {
    const at = new Date().toLocaleTimeString();
    try {
      console.log(`[${at}] ${line(await runTick())}`);
    } catch (err) {
      console.log(`[${at}] tick failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (stopping) break;
    await new Promise<void>((resolve) => {
      const t = setTimeout(resolve, EVERY_MS);
      wake = () => (clearTimeout(t), resolve());
    });
  }
}

main()
  .catch((err) => {
    console.error("Worker failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
