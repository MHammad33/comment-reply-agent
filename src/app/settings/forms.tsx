"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Provider = { id: string; name: string; defaultModel: string };
type Current = { provider: string | null; model: string | null; keyHint: string | null };

async function send(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
}

const input = "mt-1 w-full rounded border border-zinc-400 bg-transparent p-2";
const button = "rounded border border-zinc-400 px-3 py-1 hover:bg-zinc-500/10 disabled:opacity-50";

export function LlmForm({ providers, current }: { providers: Provider[]; current: Current }) {
  const router = useRouter();
  const [provider, setProvider] = useState(current.provider ?? providers[0].id);
  const [model, setModel] = useState(current.model ?? "");
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const selected = providers.find((p) => p.id === provider)!;
  const keyHint = current.provider === provider ? current.keyHint : null;

  async function act(fn: () => Promise<{ ok: boolean; text: string }>) {
    setBusy(true);
    setMessage(null);
    setMessage(await fn());
    setBusy(false);
    setApiKey(""); // never keep the key in the page longer than needed
    router.refresh();
  }

  const save = () =>
    act(async () => {
      const { ok, data } = await send("/api/settings/llm", "PUT", {
        provider,
        model: model.trim() || undefined,
        apiKey: apiKey.trim() || undefined,
      });
      return { ok, text: ok ? "Saved." : data.error };
    });

  const test = () =>
    act(async () => {
      const { ok, data } = await send("/api/settings/llm/test", "POST");
      return {
        ok,
        text: ok ? `Works: ${data.provider} (${data.model}) answered in ${data.latencyMs} ms.` : data.error,
      };
    });

  const reset = () =>
    act(async () => {
      const { ok, data } = await send("/api/settings/llm", "DELETE");
      if (ok) {
        setProvider(providers[0].id);
        setModel("");
      }
      return { ok, text: ok ? "Removed. Using the server defaults." : data.error };
    });

  return (
    <div className="mt-4 space-y-3 text-sm">
      <label className="block">
        Provider
        <select className={input} value={provider} onChange={(e) => setProvider(e.target.value)}>
          {providers.map((p) => (
            <option key={p.id} value={p.id} className="text-black">
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        Model (empty uses {selected.defaultModel})
        <input className={input} value={model} onChange={(e) => setModel(e.target.value)} placeholder={selected.defaultModel} />
      </label>
      {provider !== "fake" && (
        <label className="block">
          API key {keyHint && <span className="text-zinc-500">(saved key {keyHint}, leave empty to keep it)</span>}
          <input
            className={input}
            type="password"
            autoComplete="off"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={keyHint ? "••••••••" : "Paste your key, or leave empty to use the shared key"}
          />
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <button className={button} disabled={busy} onClick={save}>
          Save
        </button>
        <button className={button} disabled={busy} onClick={test}>
          Test connection
        </button>
        <button className={button} disabled={busy || !current.provider} onClick={reset}>
          Remove my settings
        </button>
      </div>
      {message && <p className={message.ok ? "text-green-700" : "text-red-700"}>{message.text}</p>}
    </div>
  );
}

type BrandFields = { voice: string; facts: string; signOff: string; productUrl: string };

const FACTS_MAX = 3000;

export function BrandForm(initial: BrandFields) {
  const router = useRouter();
  const [voice, setVoice] = useState(initial.voice);
  const [facts, setFacts] = useState(initial.facts);
  const [signOff, setSignOff] = useState(initial.signOff);
  const [productUrl, setProductUrl] = useState(initial.productUrl);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function save() {
    setBusy(true);
    const { ok, data } = await send("/api/settings/brand", "PUT", { voice, facts, signOff, productUrl });
    setMessage({ ok, text: ok ? "Saved." : data.error });
    setBusy(false);
    router.refresh();
  }

  return (
    <div className="mt-4 space-y-3 text-sm">
      <label className="block">
        Voice
        <textarea className={input} rows={4} value={voice} onChange={(e) => setVoice(e.target.value)} />
      </label>
      <label className="block">
        Brand facts{" "}
        <span className="text-zinc-500">
          (one per line: products, prices, shipping, returns, sales. Drafts state only these and say the team will
          check anything else.)
        </span>
        <textarea
          className={input}
          rows={10}
          maxLength={FACTS_MAX}
          value={facts}
          onChange={(e) => setFacts(e.target.value)}
          placeholder={"We ship to the US and Canada.\nFree shipping on orders over $50."}
        />
        <span className="text-xs text-zinc-500">
          {facts.length} / {FACTS_MAX}
        </span>
      </label>
      <label className="block">
        Sign-off
        <input className={input} value={signOff} onChange={(e) => setSignOff(e.target.value)} />
      </label>
      <label className="block">
        Product URL <span className="text-zinc-500">(where tracked links in buy replies go)</span>
        <input
          className={input}
          type="url"
          value={productUrl}
          onChange={(e) => setProductUrl(e.target.value)}
          placeholder="https://example.com/shop"
        />
      </label>
      <button className={button} disabled={busy} onClick={save}>
        Save brand
      </button>
      {message && <p className={message.ok ? "text-green-700" : "text-red-700"}>{message.text}</p>}
    </div>
  );
}
