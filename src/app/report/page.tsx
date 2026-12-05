import { Suspense } from "react";
import { connection } from "next/server";
import { getClickStats, type ClickStats } from "@/lib/clicks";
import { labelName } from "@/lib/labels";
import { formatDuration, getReport, type Report } from "@/lib/report";
import { AppHeader } from "../ui/AppHeader";
import { errInfo, logger } from "@/lib/log";

export default function ReportPage() {
  return (
    <>
    <AppHeader current="/report" />
    <main className="mx-auto w-full max-w-3xl px-6 py-8">
      <h1 className="text-2xl font-semibold tracking-tight">Report</h1>
      <p className="mt-1 text-sm text-muted">What the replies did for Brewline in the last 7 days. Reload to update.</p>
      <Suspense fallback={<p className="mt-6 text-sm text-muted">Loading the report...</p>}>
        <Stats />
      </Suspense>
    </main>
    </>
  );
}

async function Stats() {
  await connection();

  let stats: ClickStats;
  let report: Report;
  try {
    [stats, report] = await Promise.all([getClickStats(), getReport()]);
  } catch (err) {
    logger.error({ event: "page.error", page: "/report", err: errInfo(err) }, "Failed to load the report");
    return (
      <p className="mt-6 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
        Could not load the report. Is MongoDB running?
      </p>
    );
  }
  const none = "–";

  return (
    <div className="mt-6 space-y-8 text-sm">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="report-tiles">
        <Tile label="Replies sent" value={report.repliesSent} hint={report.repliesSent ? null : "Approve a reply to see this"} />
        <Tile
          label="Median time to reply"
          value={report.medianReplyMs === null ? none : formatDuration(report.medianReplyMs)}
          hint={report.medianReplyMs === null ? "Counted from arrival in the inbox" : "From arrival in the inbox to posted"}
        />
        <Tile label="Clicks from replies" value={report.clicks} hint="People, not link previews" />
        <Tile
          label="Approved without edits"
          value={report.withoutEdits === null ? none : `${Math.round(report.withoutEdits * 100)}%`}
          hint={report.withoutEdits === null ? "Approve a reply to see this" : "Drafts sent as written"}
        />
      </div>
      <p className="text-base" data-testid="report-buyers">
        <span className="font-semibold">
          {report.buyersAnswered} {report.buyersAnswered === 1 ? "buyer" : "buyers"} answered
        </span>
        {report.medianBuyerReplyMs !== null && (
          <>
            , median <span className="font-semibold">{formatDuration(report.medianBuyerReplyMs)}</span>
          </>
        )}
        <span className="text-muted"> · all time: {stats.humanClicks} clicks on {stats.linksCreated} tracked links, {stats.botClicks} bot previews not counted</span>
      </p>

      <section>
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Clicks by label (all time)</h2>
        <Table
          head={["Label", "Clicks"]}
          rows={stats.byLabel.map((r) => [labelName(r.label), r.clicks])}
          empty="No clicks yet. Approve a buy reply, then open its link."
        />
      </section>

      <section>
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Clicks by post (all time)</h2>
        <Table head={["Post", "Clicks"]} rows={stats.byPost.map((r) => [r.title, r.clicks])} empty="No clicks yet." />
      </section>

      <section>
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Newest links</h2>
        <Table
          head={["Link", "Reply to", "Label", "Clicks", "Last click"]}
          rows={stats.recentLinks.map((l) => [
            `/r/${l.slug}`,
            l.authorName,
            labelName(l.label),
            l.clicks,
            l.lastClickAt ? new Date(l.lastClickAt).toLocaleString("en-GB", { timeZone: "UTC" }) + " UTC" : "never",
          ])}
          empty="No tracked links yet."
        />
      </section>
    </div>
  );
}

function Tile({ label, value, hint }: { label: string; value: string | number; hint: string | null }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-4 shadow-sm">
      <div className="text-2xl font-semibold tracking-tight">{value}</div>
      <div className="mt-0.5 font-medium">{label}</div>
      {hint && <div className="mt-1 text-xs text-muted">{hint}</div>}
    </div>
  );
}

function Table({ head, rows, empty }: { head: string[]; rows: (string | number)[][]; empty: string }) {
  if (rows.length === 0) return <p className="mt-2 text-muted">{empty}</p>;
  return (
    <div className="mt-2 overflow-x-auto rounded-xl border border-border bg-surface shadow-sm">
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b border-border bg-zinc-50 text-left text-xs uppercase tracking-wide text-muted dark:bg-zinc-800/40">
            {head.map((h) => (
              <th key={h} className="px-3 py-2 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-border last:border-0">
              {r.map((cell, j) => (
                <td key={j} className={`px-3 py-2 ${typeof cell === "number" ? "tabular-nums" : ""}`}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
