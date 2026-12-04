import { connectDb } from "@/lib/db";
import { resolveLlmConfig, type LlmConfig } from "@/lib/ai/config";
import { ProviderError } from "@/lib/ai/errors";
import { draftLeased } from "@/lib/drafts";
import { logger } from "@/lib/log";
import { Comment } from "@/models";
import { backfillDue, claimNext, pauseKeyFor, pausedUntil } from "./lease";

export type DraftRun = {
  drafted: number;
  failed: number;
  // Set when the run stopped because the provider asked us to wait.
  pausedUntil: Date | null;
  // "new" comments due now that this run did not get to.
  remaining: number;
};

export type DraftPendingOptions = {
  // Automatic drafting uses the server's settings: a background job cannot read a visitor's key.
  config?: LlmConfig;
  maxComments?: number;
  // Stop claiming after this long (the job endpoint must answer before Cloud Run's timeout).
  maxMs?: number;
  now?: () => Date;
};

// Drafts due "new" comments one at a time until none is due, a limit is hit,
// or the provider is paused. Every automatic path calls this: the test form,
// the YouTube import, the job endpoint and npm run draft.
export async function draftPending(opts: DraftPendingOptions = {}): Promise<DraftRun> {
  const now = opts.now ?? (() => new Date());
  const config = opts.config ?? resolveLlmConfig(null);
  const maxComments = opts.maxComments ?? 50;
  const maxMs = opts.maxMs ?? 50_000;
  const started = Date.now();
  const key = pauseKeyFor(config);

  await connectDb();
  await backfillDue(now());

  const run: DraftRun = { drafted: 0, failed: 0, pausedUntil: null, remaining: 0 };
  while (run.drafted + run.failed < maxComments && Date.now() - started < maxMs) {
    if (key) {
      const paused = await pausedUntil(key, now());
      if (paused) {
        run.pausedUntil = paused;
        break;
      }
    }

    const lease = await claimNext(now());
    if (!lease) break;

    try {
      await draftLeased(lease, config, now());
      run.drafted += 1;
    } catch (err) {
      run.failed += 1; // draftLeased already saved and logged it
      // A rejected key fails every comment the same way: leave the rest queued.
      if (err instanceof ProviderError && err.kind === "bad_key") break;
    }
  }

  run.remaining = await Comment.countDocuments({ status: "new", nextAttemptAt: { $ne: null, $lte: now() } });
  if (run.drafted || run.failed || run.pausedUntil) {
    logger.info({ event: "drafting.run", ...run, ms: Date.now() - started }, "Drafting run finished");
  }
  return run;
}
