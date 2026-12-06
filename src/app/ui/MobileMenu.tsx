"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

type Item = { href: string; label: string };

// Phones only: a menu button that drops a full-width list of the pages,
// like an iOS menu. Closes on a pick, a tap outside, or Escape.
export function MobileMenu({ links, current }: { links: readonly Item[]; current: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onClick);
    };
  }, [open]);

  return (
    <div ref={ref} className="sm:hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="mobile-menu"
        aria-label={open ? "Close menu" : "Open menu"}
        onClick={() => setOpen((v) => !v)}
        className="-mr-2 inline-flex h-11 w-11 items-center justify-center rounded-full text-foreground transition hover:bg-fill"
      >
        <svg aria-hidden viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
          {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
        </svg>
      </button>

      {open && (
        <>
          {/* Dims the page under the menu. Absolute, not fixed: the header's
              backdrop blur makes it the box that fixed children are placed in. */}
          <div aria-hidden className="absolute inset-x-0 top-14 h-dvh bg-black/20 dark:bg-black/50" />
          <nav
            id="mobile-menu"
            aria-label="Main"
            className="absolute inset-x-0 top-14 border-b border-border/70 bg-surface/95 px-4 pb-4 pt-2 shadow-lg backdrop-blur-xl"
          >
            <ul className="overflow-hidden rounded-2xl bg-fill">
              {links.map((l) => (
                <li key={l.href} className="border-b border-border/70 last:border-0">
                  <Link
                    href={l.href}
                    aria-current={l.href === current ? "page" : undefined}
                    onClick={() => setOpen(false)}
                    className={`flex min-h-12 items-center justify-between px-4 text-[17px] ${
                      l.href === current ? "font-semibold text-accent-text" : "text-foreground"
                    }`}
                  >
                    {l.label}
                    {l.href === current && (
                      <svg aria-hidden viewBox="0 0 20 20" className="h-5 w-5" fill="currentColor">
                        <path fillRule="evenodd" d="M16.7 5.3a1 1 0 0 1 0 1.4l-8 8a1 1 0 0 1-1.4 0l-4-4a1 1 0 1 1 1.4-1.4L8 12.6l7.3-7.3a1 1 0 0 1 1.4 0Z" clipRule="evenodd" />
                      </svg>
                    )}
                  </Link>
                </li>
              ))}
              <li>
                <a
                  href="/sandbox"
                  target="_blank"
                  onClick={() => setOpen(false)}
                  className="flex min-h-12 items-center justify-between px-4 text-[17px] text-foreground"
                >
                  Sandbox post
                  <span className="text-[15px] text-muted">opens in new tab ↗</span>
                </a>
              </li>
            </ul>
          </nav>
        </>
      )}
    </div>
  );
}
