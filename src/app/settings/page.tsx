import { Suspense } from "react";
import { connection } from "next/server";
import { getBrand } from "@/lib/brand";
import { readVisitorSettings } from "@/lib/http";
import { describeVisitorSettings, resolveLlmConfig } from "@/lib/ai/config";
import { PROVIDERS } from "@/lib/ai/providers";
import { dailyCap, serverKeyCallsToday } from "@/lib/ai/usageCap";
import { BrandForm, LlmForm } from "./forms";
import { AppHeader } from "../ui/AppHeader";

export default function SettingsPage() {
  return (
    <>
    <AppHeader current="/settings" />
    <main className="mx-auto w-full max-w-3xl px-6 py-8">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      <Suspense fallback={<p className="mt-6 text-sm text-muted">Loading settings...</p>}>
        <SettingsContent />
      </Suspense>
    </main>
    </>
  );
}

async function SettingsContent() {
  await connection();

  const [brand, visitor, callsToday] = await Promise.all([
    getBrand(),
    readVisitorSettings(),
    serverKeyCallsToday(),
  ]);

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
    <div className="mt-6 space-y-6">
      <section className="rounded-xl border border-border bg-surface p-5 shadow-sm">
        <h2 className="text-lg font-semibold">AI provider</h2>
        <p className="mt-1 text-sm text-muted">
          Your key is encrypted and kept only in a cookie in this browser. It is never stored on the server or
          shown again.
        </p>
        <p className="mt-3 text-sm">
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
            <span className="text-red-700 dark:text-red-300">{activeError}</span>
          )}
        </p>
        <LlmForm providers={providers} current={describeVisitorSettings(visitor)} />
      </section>

      <section className="rounded-xl border border-border bg-surface p-5 shadow-sm">
        <h2 className="text-lg font-semibold">Brand voice and facts: {brand.name}</h2>
        <p className="mt-1 text-sm text-muted">
          Voice and fact changes apply to new drafts. Use Regenerate on a comment to redraft it. A new product URL applies to links created after you save.
        </p>
        <BrandForm voice={brand.voice} facts={brand.facts} signOff={brand.signOff} productUrl={brand.productUrl} />
      </section>
    </div>
  );
}
