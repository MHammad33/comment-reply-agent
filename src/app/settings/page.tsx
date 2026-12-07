import { Suspense } from "react";
import { connection } from "next/server";
import { getBrand } from "@/lib/brand";
import { isOwnerRequest, readVisitorSettings } from "@/lib/http";
import { ownerSignInEnabled } from "@/lib/owner";
import { youTubeStatus } from "@/lib/youtube/connection";
import { CONNECT_RESULTS, type ConnectResult } from "@/lib/youtube/flow";
import { YouTubeCard } from "./YouTubeCard";
import { describeVisitorSettings, resolveLlmConfig } from "@/lib/ai/config";
import { PROVIDERS } from "@/lib/ai/providers";
import { dailyCap, serverKeyCallsToday } from "@/lib/ai/usageCap";
import { BrandForm, LlmForm, OwnerForm } from "./forms";
import { AppHeader } from "../ui/AppHeader";
import { CARD } from "../ui/Card";

export default function SettingsPage({ searchParams }: PageProps<"/settings">) {
  return (
    <>
    <AppHeader current="/settings" />
    <main className="mx-auto w-full max-w-3xl px-4 pt-8 pb-16 sm:px-6 sm:pt-10">
      <h1 className="text-[28px] font-bold sm:text-[34px] leading-tight tracking-tight">Settings</h1>
      <Suspense fallback={<p className="mt-6 text-sm text-muted">Loading settings...</p>}>
        <SettingsContent searchParams={searchParams} />
      </Suspense>
    </main>
    </>
  );
}

async function SettingsContent({ searchParams }: { searchParams: PageProps<"/settings">["searchParams"] }) {
  await connection();

  const [brand, visitor, callsToday, owner, youtube, params] = await Promise.all([
    getBrand(),
    readVisitorSettings(),
    serverKeyCallsToday(),
    isOwnerRequest(),
    youTubeStatus(),
    searchParams,
  ]);
  // The outcome of Connect YouTube, from the callback's redirect.
  const result = typeof params.youtube === "string" && params.youtube in CONNECT_RESULTS ? (params.youtube as ConnectResult) : null;
  const notice = result ? { ok: result === "connected" || result === "disconnected", text: CONNECT_RESULTS[result] } : null;

  // What would be used right now. Only safe fields go to the browser.
  let active: { provider: string; model: string; keySource: string } | null = null;
  let activeError: string | null = null;
  try {
    const c = resolveLlmConfig(visitor);
    active = { provider: PROVIDERS[c.provider].name, model: c.model, keySource: c.keySource };
  } catch (err) {
    activeError = err instanceof Error ? err.message : String(err);
  }

  const providers = Object.values(PROVIDERS).map((p) => ({
    id: p.id,
    name: p.name,
    defaultModel: p.defaultModel,
  }));

  return (
    <div className="mt-8 space-y-8">
      <section className={`${CARD} scroll-mt-20 p-5 sm:p-6`} id="youtube">
        <h2 className="text-xl font-semibold tracking-tight">YouTube</h2>
        <p className="mt-1 text-[15px] text-muted">
          Connect the brand&apos;s channel to bring in comments from every video and post approved replies back. The login
          is stored encrypted on the server and never shown.
        </p>
        <YouTubeCard status={youtube} owner={owner} notice={notice} />
      </section>

      <section className={`${CARD} p-5 sm:p-6`}>
        <h2 className="text-xl font-semibold tracking-tight">AI provider</h2>
        <p className="mt-1 text-[15px] text-muted">
          Your key is encrypted and kept only in a cookie in this browser. It is never stored on the server or
          shown again.
        </p>
        <p className="mt-4 rounded-xl bg-fill px-4 py-3 text-[15px]">
          {active ? (
            <>
              Now using <strong>{active.provider}</strong> ({active.model}) with{" "}
              {active.keySource === "visitor"
                ? "your key"
                : active.keySource === "server"
                  ? `the shared key (${callsToday} of ${dailyCap()} calls used today)`
                  : "no key (offline fake provider)"}
              .
            </>
          ) : (
            <span className="text-danger">{activeError}</span>
          )}
        </p>
        <LlmForm providers={providers} current={describeVisitorSettings(visitor)} />
      </section>

      <section className={`${CARD} p-5 sm:p-6`}>
        <h2 className="text-xl font-semibold tracking-tight">Brand voice and facts: {brand.name}</h2>
        <p className="mt-1 text-[15px] text-muted">
          Voice and fact changes apply to new drafts. Use Regenerate on a comment to redraft it. A new product URL applies to links created after you save.
        </p>
        <BrandForm voice={brand.voice} facts={brand.facts} signOff={brand.signOff} productUrl={brand.productUrl} />
      </section>

      {ownerSignInEnabled() && (
        <section className={`${CARD} p-5 sm:p-6`}>
          <h2 className="text-xl font-semibold tracking-tight">Channel owner</h2>
          <p className="mt-1 text-[15px] text-muted">
            Approving a YouTube reply posts it on the real channel, so only the owner can do it. Everyone else can read
            the YouTube comments and drafts, and try the full loop on the sandbox post.
          </p>
          <OwnerForm owner={owner} />
        </section>
      )}
    </div>
  );
}
