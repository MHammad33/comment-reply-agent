import { Suspense } from "react";
import { connection } from "next/server";
import { getClickStats, type ClickStats } from "@/lib/clicks";
import { labelName } from "@/lib/labels";
import { formatDuration, getReport, type Report } from "@/lib/report";
import { AppHeader } from "../ui/AppHeader";
import { CARD } from "../ui/Card";
import { errInfo, logger } from "@/lib/log";
import { SOURCE_NAME, SOURCE_PLATFORM, pickSource } from "@/lib/source";
import { youTubeStatus } from "@/lib/youtube/connection";
import { SourceTabs } from "../ui/SourceTabs";

export default function ReportPage({ searchParams }: PageProps<"/report">) {
  return (
    <>
    <AppHeader current="/report" />
    <main className="mx-auto w-full max-w-3xl px-4 pt-8 pb-16 sm:px-6 sm:pt-10">
      <h1 className="text-[28px] font-bold sm:text-[34px] leading-tight tracking-tight">Report</h1>
      <p className="mt-1 text-[15px] text-muted">What the replies did in the last 7 days. Reload to update.</p>
      <Suspense fallback={<p className="mt-6 text-sm text-muted">Loading the report...</p>}>
        <Stats searchParams={searchParams} />
      </Suspense>
    </main>
    </>
  );
}

async function Stats({ searchParams }: { searchParams: PageProps<"/report">["searchParams"] }) {
  await connection();

  let stats: ClickStats;
  let report: Report;
  let source: ReturnType<typeof pickSource>;
  try {
    const [params, youtube] = await Promise.all([searchParams, youTubeStatus()]);
    source = pickSource(params.source, youtube.connected !== null);
    const platform = SOURCE_PLATFORM[source];
    [stats, report] = await Promise.all([getClickStats({ platform }), getReport(new Date(), { platform })]);
  } catch (err) {
    logger.error({ event: "page.error", page: "/report", err: errInfo(err) }, "Failed to load the report");
    return (
      <p className="mt-6 rounded-xl bg-red-500/10 p-4 text-sm text-danger">
        Could not load the report. Is MongoDB running?
      </p>
    );
  }
  const none = "–";

  return (
    <>
    <SourceTabs current={source} path="/report" />
    <p className="mt-3 text-[13px] text-muted">Numbers for {SOURCE_NAME[source]} only.</p>
    <div className="mt-6 space-y-10 text-[15px]">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="report-tiles" data-tour="report">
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
      <p className="text-[17px]" data-testid="report-buyers">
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
        <h2 className="text-xl font-semibold tracking-tight">Clicks by label (all time)</h2>
        <Table
          head={["Label", "Clicks"]}
          rows={stats.byLabel.map((r) => [labelName(r.label), r.clicks])}
          empty="No clicks yet. Approve a buy reply, then open its link."
        />
      </section>

      <section>
        <h2 className="text-xl font-semibold tracking-tight">Clicks by post (all time)</h2>
        <Table head={["Post", "Clicks"]} rows={stats.byPost.map((r) => [r.title, r.clicks])} empty="No clicks yet." />
      </section>

      <section>
        <h2 className="text-xl font-semibold tracking-tight">Newest links</h2>
        <Table
          head={["Link", "Reply to", "Label", "Clicks", "Last click"]}
          desktopOnly={[2, 4]}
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
    </>
  );
}

function Tile({ label, value, hint }: { label: string; value: string | number; hint: string | null }) {
  return (
    <div className={`${CARD} p-4 sm:p-5`}>
      <div className="text-[13px] font-medium text-muted">{label}</div>
      <div className="mt-1 text-[28px] font-semibold leading-none sm:text-[34px] tracking-tight tabular-nums">{value}</div>
      {hint && <div className="mt-2 text-[13px] text-muted">{hint}</div>}
    </div>
  );
}

// desktopOnly: column indexes left out on phones, so the table fits without scrolling sideways.
function Table({ head, rows, empty, desktopOnly = [] }: { head: string[]; rows: (string | number)[][]; empty: string; desktopOnly?: number[] }) {
  const hide = (j: number) => (desktopOnly.includes(j) ? "hidden sm:table-cell" : "");
  if (rows.length === 0) return <p className="mt-3 text-muted">{empty}</p>;
  return (
    <div className={`mt-3 overflow-x-auto ${CARD}`}>
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b border-border text-left text-[13px] text-muted">
            {head.map((h, j) => (
              <th key={h} className={`px-3 py-2.5 font-medium sm:px-4 ${hide(j)}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-border last:border-0">
              {r.map((cell, j) => (
                <td key={j} className={`px-3 py-3 break-words sm:px-4 ${typeof cell === "number" ? "tabular-nums" : ""} ${hide(j)}`}>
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
