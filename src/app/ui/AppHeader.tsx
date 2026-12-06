import Link from "next/link";
import { LiveUpdates } from "../LiveUpdates";
import { AppIcon } from "./AppIcon";
import { MobileMenu } from "./MobileMenu";

const LINKS = [
  { href: "/", label: "Inbox" },
  { href: "/report", label: "Report" },
  { href: "/settings", label: "Settings" },
] as const;

export type NavHref = (typeof LINKS)[number]["href"];

// A translucent bar like a macOS toolbar: app name left, a segmented control
// for the three pages, live status right. On phones the pages move into a menu.
export function AppHeader({ current }: { current: NavHref }) {
  return (
    <header className="sticky top-0 z-10 border-b border-border/70 bg-surface/75 backdrop-blur-xl backdrop-saturate-150">
      <div className="mx-auto flex h-14 w-full max-w-3xl items-center gap-3 px-4 sm:gap-4 sm:px-6">
        {/* Icon only on phones, icon and name from sm up. */}
        <Link href="/" className="flex min-w-0 items-center gap-2.5 text-[15px] font-semibold tracking-tight" aria-label="Comment Reply Agent, Inbox">
          <AppIcon className="h-8 w-8 shrink-0 sm:h-7 sm:w-7" />
          <span className="hidden sm:inline">Comment Reply Agent</span>
          <span className="text-[13px] font-normal text-muted" title="The brand these replies are written for">
            Brewline
          </span>
        </Link>
        <nav className="ml-auto hidden items-center rounded-lg bg-fill p-0.5 text-[13px] sm:flex" aria-label="Main">
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={l.href === current ? "page" : undefined}
              className={`rounded-md px-3 py-1 transition ${
                l.href === current
                  ? "bg-surface font-semibold text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.12)] dark:bg-zinc-600"
                  : "font-medium text-muted hover:text-foreground"
              }`}
            >
              {l.label}
            </Link>
          ))}
        </nav>
        {/* The inbox has its own, plainer link to the sandbox. */}
        {current !== "/" && (
          <a href="/sandbox" target="_blank" className="hidden text-[13px] font-medium text-accent-text hover:underline sm:inline" title="The public demo post, in a new tab">
            Sandbox ↗
          </a>
        )}
        <span className="ml-auto sm:ml-0">
          <LiveUpdates />
        </span>
        <MobileMenu links={LINKS} current={current} />
      </div>
    </header>
  );
}
