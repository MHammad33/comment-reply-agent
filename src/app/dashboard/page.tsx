import { Suspense } from "react";
import { connection } from "next/server";
import { getClickStats, type ClickStats } from "@/lib/clicks";
import { labelName } from "@/lib/labels";
import { AppHeader } from "../ui/AppHeader";
import { errInfo, logger } from "@/lib/log";

export default function DashboardPage() {
  return (
    <>
    <AppHeader current="/dashboard" />
    <main className="mx-auto w-full max-w-3xl px-6 py-8">
      <h1 className="text-2xl font-semibold tracking-tight">Report</h1>
      <p className="mt-1 text-sm text-zinc-500">Clicks on tracked links in approved replies. Reload to update.</p>
      <Suspense fallback={<p className="mt-6 text-sm text-zinc-500">Loading clicks...</p>}>
        <Stats />
      </Suspense>
    </main>
    </>
  );
}

async function Stats() {
  await connection();

  let stats: ClickStats;
  try {
    stats = await getClickStats();
  } catch (err) {
    logger.error({ event: "page.error", page: "/dashboard", err: errInfo(err) }, "Failed to load click stats");
    return (
      <p className="mt-6 rounded border border-red-300 bg-red-50 p-3 text-sm text-red-700">
        Could not load clicks. Is MongoDB running?
      </p>
    );
  }

  return (
    <div className="mt-6 space-y-8 text-sm">
      <div className="grid grid-cols-3 gap-3">
        <Tile label="Clicks" value={stats.humanClicks} />
        <Tile label="Tracked links" value={stats.linksCreated} />
        <Tile label="Bot previews (not counted)" value={stats.botClicks} />
      </div>

      <section>
        <h2 className="text-lg font-medium">By label</h2>
        <Table
          head={["Label", "Clicks"]}
          rows={stats.byLabel.map((r) => [labelName(r.label), r.clicks])}
          empty="No clicks yet. Approve a buy reply, then open its link."
        />
      </section>

      <section>
        <h2 className="text-lg font-medium">By post</h2>
        <Table head={["Post", "Clicks"]} rows={stats.byPost.map((r) => [r.title, r.clicks])} empty="No clicks yet." />
      </section>

      <section>
        <h2 className="text-lg font-medium">Newest links</h2>
        <Table
          head={["Link", "Reply to", "Label", "Clicks", "Last click"]}
          rows={stats.recentLinks.map((l) => [
            `/r/${l.slug}`,
            l.authorName,
            l.label,
            l.clicks,
            l.lastClickAt ? new Date(l.lastClickAt).toLocaleString("en-GB", { timeZone: "UTC" }) + " UTC" : "never",
          ])}
          empty="No tracked links yet."
        />
      </section>
    </div>
  );
}

function Tile({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded border border-zinc-300 p-4">
      <div className="text-2xl font-semibold">{value}</div>
      <div className="text-zinc-500">{label}</div>
    </div>
  );
}

function Table({ head, rows, empty }: { head: string[]; rows: (string | number)[][]; empty: string }) {
  if (rows.length === 0) return <p className="mt-2 text-zinc-500">{empty}</p>;
  return (
    <table className="mt-2 w-full border-collapse">
      <thead>
        <tr className="border-b border-zinc-300 text-left text-zinc-500">
          {head.map((h) => (
            <th key={h} className="py-1 pr-3 font-normal">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="border-b border-zinc-200">
            {r.map((cell, j) => (
              <td key={j} className="py-1 pr-3">
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
