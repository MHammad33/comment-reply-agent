import { draftPending, type DraftPendingOptions, type DraftRun } from "./queue";

export type DrainOptions = Pick<DraftPendingOptions, "config" | "now"> & {
  // Stop after this many drafting attempts in total.
  maxComments?: number;
  // Keep going forever, checking every idleMs when nothing is due (local
  // stand-in for the scheduler that calls /api/jobs/draft once deployed).
  watch?: boolean;
  idleMs?: number;
  // Without watch: wait out a provider pause up to this long, else stop.
  maxWaitMs?: number;
  sleep?: (ms: number) => Promise<void>;
  onRun?: (run: DraftRun) => void;
};

export type DrainResult = {
  drafted: number;
  failed: number;
  // Why it stopped. Watch mode stops only on "bad_key" or "limit".
  stopped: "empty" | "limit" | "long_pause" | "bad_key";
  pausedUntil: Date | null;
};

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// Drafts until nothing is due. Waits out short provider pauses (per-minute
// rate limits), so a script drains the whole backlog by itself.
export async function drainQueue(opts: DrainOptions = {}): Promise<DrainResult> {
  const now = opts.now ?? (() => new Date());
  const sleep = opts.sleep ?? realSleep;
  const maxComments = opts.maxComments ?? Infinity;
  const idleMs = opts.idleMs ?? 10_000;
  const maxWaitMs = opts.maxWaitMs ?? 2 * 60_000;
  const total = { drafted: 0, failed: 0 };

  for (;;) {
    const left = maxComments - total.drafted - total.failed;
    if (left <= 0) return { ...total, stopped: "limit", pausedUntil: null };

    const run = await draftPending({ config: opts.config, now, maxComments: Math.min(50, left) });
    total.drafted += run.drafted;
    total.failed += run.failed;
    opts.onRun?.(run);

    // Every further comment would fail the same way.
    if (run.badKey) return { ...total, stopped: "bad_key", pausedUntil: null };

    if (run.pausedUntil) {
      const wait = run.pausedUntil.getTime() - now().getTime() + 250;
      if (!opts.watch && wait > maxWaitMs) return { ...total, stopped: "long_pause", pausedUntil: run.pausedUntil };
      await sleep(Math.max(wait, 0));
      continue;
    }
    if (run.drafted + run.failed > 0) continue;

    // Nothing claimable right now (none due, or another worker holds the leases).
    if (!opts.watch) return { ...total, stopped: "empty", pausedUntil: null };
    await sleep(idleMs);
  }
}
