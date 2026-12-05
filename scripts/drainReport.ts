import type { DrainResult } from "../src/lib/drafting/drain";
import type { DraftRun } from "../src/lib/drafting/queue";

// Console output shared by npm run draft and the YouTube import.

export function logRun(run: DraftRun) {
  if (!run.drafted && !run.failed && !run.pausedUntil) return;
  const wait = run.pausedUntil ? `, provider paused, waiting ${Math.ceil((run.pausedUntil.getTime() - Date.now()) / 1000)} s` : "";
  console.log(`  drafted ${run.drafted}, failed ${run.failed}, ${run.remaining} still due${wait}`);
}

export function describeDrain(r: DrainResult): string {
  const counts = `Drafted ${r.drafted}, failed ${r.failed}.`;
  switch (r.stopped) {
    case "empty":
      return `${counts} Nothing else is due.${r.failed ? " Failed comments retry on their own; see the review page." : ""}`;
    case "limit":
      return `${counts} Stopped at the --limit. Run again to continue.`;
    case "bad_key":
      return `${counts} The provider rejected the API key. Fix it in .env.local or Settings, then run npm run draft.`;
    case "long_pause":
      return `${counts} Drafting is paused until ${r.pausedUntil?.toLocaleTimeString()} (a provider or daily limit). The rest stay queued; run npm run draft after that.`;
  }
}
