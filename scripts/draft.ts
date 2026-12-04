import { config } from "dotenv";
config({ path: ".env.local", quiet: true });

import mongoose from "mongoose";
import { connectDb } from "../src/lib/db";
import { resolveLlmConfig } from "../src/lib/ai/config";
import { ProviderError } from "../src/lib/ai/errors";
import { processComment } from "../src/lib/drafts";
import { Comment } from "../src/models";

// Usage: npm run draft [-- --limit N] [--concurrency N] [--rpm N]
// --rpm spaces out call starts to stay under a provider's requests-per-minute limit.
// Drafts comments that are still "new", using the server's LLM settings.
// Already drafted comments are never sent again.

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`);
  const n = i >= 0 ? Number(process.argv[i + 1]) : fallback;
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

const HARD_MAX = 500; // safety net on calls per run, whatever --limit says

async function main() {
  const limit = Math.min(arg("limit", HARD_MAX), HARD_MAX);
  const concurrency = arg("concurrency", 4);
  const rpm = arg("rpm", 0);
  const minGapMs = rpm ? Math.ceil(60_000 / rpm) : 0;
  let nextStartAt = 0;
  // Shared across workers: each call reserves the next free start slot.
  async function pace() {
    if (!minGapMs) return;
    const now = Date.now();
    const startAt = Math.max(now, nextStartAt);
    nextStartAt = startAt + minGapMs;
    if (startAt > now) await new Promise((r) => setTimeout(r, startAt - now));
  }

  const llm = resolveLlmConfig(null);
  await connectDb();

  const pending = await Comment.find({ status: "new" }, { _id: 1 }).sort({ publishedAt: 1 }).limit(limit).lean();
  const ids = pending.map((c) => String(c._id));
  console.log(`Drafting ${ids.length} comments with ${llm.provider} (${llm.model}), concurrency ${concurrency}${rpm ? `, max ${rpm} requests/min` : ""}.`);

  const latencies: number[] = [];
  const failures: { id: string; error: string }[] = [];
  let next = 0;

  async function worker() {
    while (next < ids.length) {
      const id = ids[next++];
      await pace();
      try {
        const r = await processComment(id, llm);
        latencies.push(r.latencyMs);
        console.log(`  ok   ${id}  ${r.label.padEnd(12)} ${r.latencyMs} ms`);
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        failures.push({ id, error });
        console.log(`  FAIL ${id}  ${error}`);
        // Daily cap or a bad key: every further call would fail the same way.
        if (err instanceof ProviderError && (err.kind === "daily_cap" || err.kind === "bad_key")) next = ids.length;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, ids.length) }, worker));

  latencies.sort((a, b) => a - b);
  const avg = latencies.length ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : 0;
  const p95 = latencies.length ? latencies[Math.min(latencies.length - 1, Math.ceil(latencies.length * 0.95) - 1)] : 0;

  console.log(
    `\nDone. Drafted ${latencies.length}, failed ${failures.length}. ` +
      `Latency avg ${avg} ms, p95 ${p95} ms (provider ${llm.provider}, model ${llm.model}).`,
  );
  if (failures.length) process.exitCode = 1;
}

main()
  .catch((err) => {
    console.error("Draft run failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
