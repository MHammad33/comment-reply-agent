"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "../ui/Button";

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

const input =
  "mt-1.5 w-full rounded-xl bg-fill px-3.5 py-2.5 text-base font-normal sm:text-[15px] outline-none transition focus:bg-surface focus:ring-3 focus:ring-accent/40";
const label = "block text-[13px] font-semibold";
const messageTone = (ok: boolean) => (ok ? "text-success" : "text-danger");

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
    <div className="mt-4 space-y-4 text-sm">
      <label className={label}>
        Provider
        <select className={`${input} select-chevron`} value={provider} onChange={(e) => setProvider(e.target.value)}>
          {providers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className={label}>
        Model (empty uses {selected.defaultModel})
        <input className={input} value={model} onChange={(e) => setModel(e.target.value)} placeholder={selected.defaultModel} />
      </label>
      {provider !== "fake" && (
        <label className={label}>
          API key {keyHint && <span className="font-normal text-muted">(saved key {keyHint}, leave empty to keep it)</span>}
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
        <Button variant="primary" disabled={busy} onClick={save}>
          Save
        </Button>
        <Button disabled={busy} onClick={test}>
          Test connection
        </Button>
        <Button variant="ghost" disabled={busy || !current.provider} onClick={reset}>
          Remove my settings
        </Button>
      </div>
      {message && <p className={messageTone(message.ok)}>{message.text}</p>}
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
    <div className="mt-4 space-y-4 text-sm">
      <label className={label}>
        Voice
        <textarea className={input} rows={4} value={voice} onChange={(e) => setVoice(e.target.value)} />
      </label>
      <label className={label}>
        Brand facts{" "}
        <span className="font-normal text-muted">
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
        <span className="text-xs font-normal text-muted">
          {facts.length} / {FACTS_MAX}
        </span>
      </label>
      <label className={label}>
        Sign-off
        <input className={input} value={signOff} onChange={(e) => setSignOff(e.target.value)} />
      </label>
      <label className={label}>
        Product URL <span className="font-normal text-muted">(where tracked links in buy replies go)</span>
        <input
          className={input}
          type="url"
          value={productUrl}
          onChange={(e) => setProductUrl(e.target.value)}
          placeholder="https://example.com/shop"
        />
      </label>
      <Button variant="primary" disabled={busy} onClick={save}>
        Save brand
      </Button>
      {message && <p className={messageTone(message.ok)}>{message.text}</p>}
    </div>
  );
}

// Channel owner sign-in. Unlocks Approve on YouTube comments in this browser.
export function OwnerForm({ owner }: { owner: boolean }) {
  const router = useRouter();
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function act(method: "POST" | "DELETE") {
    setBusy(true);
    setMessage(null);
    const { ok, data } = await send("/api/owner", method, method === "POST" ? { secret } : undefined);
    setBusy(false);
    setSecret(""); // never keep the secret in the page longer than needed
    setMessage({ ok, text: ok ? (method === "POST" ? "Signed in." : "Signed out.") : data.error });
    router.refresh();
  }

  if (owner) {
    return (
      <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
        <span className="text-[15px]">You are signed in as the channel owner in this browser.</span>
        <Button disabled={busy} onClick={() => act("DELETE")}>
          Sign out
        </Button>
        {message && <span className={messageTone(message.ok)}>{message.text}</span>}
      </div>
    );
  }

  return (
    <form
      className="mt-4 space-y-4 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        act("POST");
      }}
    >
      <label className={label}>
        Owner secret
        <input
          className={input}
          type="password"
          autoComplete="current-password"
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
        />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary" type="submit" disabled={busy || !secret.trim()}>
          Sign in
        </Button>
        {message && <span className={messageTone(message.ok)}>{message.text}</span>}
      </div>
    </form>
  );
}
