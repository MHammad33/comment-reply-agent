"use client";

import { useState } from "react";
import { GUIDE_COOKIE, GUIDE_HIDDEN, type DemoVideo } from "@/lib/guide";
import { CARD } from "./Card";
import { Button } from "./Button";

const YEAR = 60 * 60 * 24 * 365;

// Shown to visitors (not the owner) at the top of the inbox: two ways to try
// the product without an account. Closing it is remembered in a cookie; a
// small link brings it back.
export function VisitorGuide({ open: initiallyOpen, video }: { open: boolean; video: DemoVideo | null }) {
  const [open, setOpen] = useState(initiallyOpen);

  const set = (next: boolean) => {
    document.cookie = next
      ? `${GUIDE_COOKIE}=; path=/; max-age=0; samesite=lax`
      : `${GUIDE_COOKIE}=${GUIDE_HIDDEN}; path=/; max-age=${YEAR}; samesite=lax`;
    setOpen(next);
  };

  if (!open) {
    return (
      <button type="button" onClick={() => set(true)} className="mt-4 text-[15px] font-medium text-accent-text hover:underline" data-testid="guide-reopen">
        How to try it
      </button>
    );
  }

  return (
    <section className={`mt-6 ${CARD} p-5 sm:p-6`} aria-labelledby="guide-title" data-testid="visitor-guide">
      <h2 id="guide-title" className="text-xl font-semibold tracking-tight">
        Try it in 2 minutes
      </h2>
      <p className="mt-1 text-[15px] text-muted">
        An inbox for a brand&apos;s social comments. AI labels each comment and drafts a reply. Nothing is posted until a person approves it.
      </p>

      <div className={`mt-5 grid gap-5 ${video ? "sm:grid-cols-2" : ""}`}>
        {video && (
          <Path title="See it on real YouTube">
            <li>
              Comment on{" "}
              <a href={video.url} target="_blank" rel="noopener noreferrer" className="font-medium text-accent-text hover:underline">
                {video.title} ↗
              </a>{" "}
              from any Google account.
            </li>
            <li>Come back to the YouTube tab. In about a minute your comment is here, labeled, with a reply drafted.</li>
            <li>Only the channel owner can post on YouTube, so you can read the draft but not approve it.</li>
          </Path>
        )}
        <Path title="Run the whole loop yourself">
          <li>
            <a href="/sandbox" target="_blank" className="font-medium text-accent-text hover:underline">
              Comment on the sandbox post ↗
            </a>{" "}
            as a customer. Ask where to buy, or complain.
          </li>
          <li>Open the Sandbox tab. Approve the draft, or edit it first.</li>
          <li>The reply shows up under your comment with a tracked link. Click it, then open Report.</li>
        </Path>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-muted">No sign-up. The sandbox is part of this app.</p>
        <Button onClick={() => set(false)}>Got it</Button>
      </div>
    </section>
  );
}

function Path({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="text-[15px] font-semibold">{title}</h3>
      <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-[15px] marker:text-muted">{children}</ol>
    </div>
  );
}
