import Link from "next/link";
import { SOURCES, SOURCE_NAME, type Source } from "@/lib/source";

// YouTube | Sandbox, as a segmented control. Plain links, so the choice lives
// in the URL (?source=) and survives a reload or a shared link.
export function SourceTabs({ current, path }: { current: Source; path: "/" | "/report" }) {
  return (
    <nav className="mt-5 inline-flex rounded-lg bg-fill p-0.5 text-[13px]" aria-label="Comment source">
      {SOURCES.map((s) => (
        <Link
          key={s}
          href={`${path}?source=${s}`}
          aria-current={s === current ? "page" : undefined}
          className={`rounded-md px-4 py-1.5 transition ${
            s === current
              ? "bg-surface font-semibold text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.12)] dark:bg-zinc-600"
              : "font-medium text-muted hover:text-foreground"
          }`}
        >
          {SOURCE_NAME[s]}
        </Link>
      ))}
    </nav>
  );
}
