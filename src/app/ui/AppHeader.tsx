import Link from "next/link";
import { LiveUpdates } from "../LiveUpdates";

const LINKS = [
  { href: "/", label: "Inbox" },
  { href: "/report", label: "Report" },
  { href: "/settings", label: "Settings" },
] as const;

export type NavHref = (typeof LINKS)[number]["href"];

export function AppHeader({ current }: { current: NavHref }) {
  return (
    <header className="sticky top-0 z-10 border-b border-border bg-surface/85 backdrop-blur">
      <div className="mx-auto flex h-14 w-full max-w-3xl items-center gap-3 px-6">
        <Link href="/" className="font-semibold tracking-tight">
          Comment Reply Agent
        </Link>
        <span className="rounded-full border border-border px-2 py-0.5 text-xs text-muted" title="The brand these replies are written for">
          Brewline
        </span>
        <nav className="ml-auto flex items-center gap-1 text-sm" aria-label="Main">
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={l.href === current ? "page" : undefined}
              className={`rounded-md px-2.5 py-1.5 transition-colors ${
                l.href === current ? "bg-zinc-100 font-medium text-foreground dark:bg-zinc-800" : "text-muted hover:text-foreground"
              }`}
            >
              {l.label}
            </Link>
          ))}
          {/* The inbox has its own, plainer link to the sandbox. */}
          {current !== "/" && (
          <a href="/sandbox" target="_blank" className="rounded-md px-2.5 py-1.5 text-muted transition-colors hover:text-foreground" title="The public demo post, in a new tab">
            Sandbox ↗
          </a>
          )}
        </nav>
        <LiveUpdates />
      </div>
    </header>
  );
}
