import { APIConnectionError, APIError } from "openai";
import { ContentFilterFinishReasonError, LengthFinishReasonError } from "openai/core/error";
import { AppError } from "@/lib/errors";

// What went wrong with an LLM call, in terms the drafting queue can act on:
// wait and retry (rate_limited, daily_cap), back off (provider_down),
// retry once (bad_output), or stop and ask a human (bad_key).
export const PROVIDER_ERROR_KINDS = ["rate_limited", "daily_cap", "provider_down", "bad_key", "bad_output"] as const;
export type ProviderErrorKind = (typeof PROVIDER_ERROR_KINDS)[number];

const STATUS: Record<ProviderErrorKind, number> = {
  rate_limited: 429,
  daily_cap: 429,
  bad_key: 401,
  provider_down: 502,
  bad_output: 502,
};

// The message is plain and safe to show. Raw provider text goes to the log only.
export class ProviderError extends AppError {
  constructor(
    public readonly kind: ProviderErrorKind,
    message: string,
    // How long to wait before trying again. Null when waiting will not help.
    public readonly retryAfterMs: number | null = null,
  ) {
    super(STATUS[kind], message);
    this.name = "ProviderError";
  }
}

// Rate limits up to this are per minute: retry soon. Longer ones are daily quotas.
export const SHORT_LIMIT_MS = 60_000;
export const DEFAULT_RETRY_MS = 10_000;
const MAX_RETRY_MS = 24 * 60 * 60_000;

const clamp = (ms: number) => Math.min(Math.max(Math.ceil(ms), 0), MAX_RETRY_MS);

// "2.445s", "397.499999ms", "7m12.5s", "1h2m3s" as Groq writes them.
export function parseDuration(text: string): number | null {
  const m = /^(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m(?!s))?(?:(\d+(?:\.\d+)?)s)?(?:(\d+(?:\.\d+)?)ms)?$/.exec(text.trim());
  if (!m || !text.trim()) return null;
  const [, h, min, s, ms] = m.map((v) => (v ? Number(v) : 0));
  return h * 3_600_000 + min * 60_000 + s * 1000 + ms;
}

// How long the provider asks us to wait: retry-after-ms header, then
// retry-after (seconds or a date), then "try again in ..." in the message.
export function parseRetryAfter(headers: Headers | undefined, message: string, now = Date.now()): number | null {
  const ms = Number(headers?.get("retry-after-ms"));
  if (headers?.get("retry-after-ms") && Number.isFinite(ms) && ms >= 0) return clamp(ms);

  const ra = headers?.get("retry-after")?.trim();
  if (ra) {
    const seconds = Number(ra);
    if (Number.isFinite(seconds) && seconds >= 0) return clamp(seconds * 1000);
    const at = Date.parse(ra);
    if (!Number.isNaN(at)) return clamp(at - now);
  }

  // The sentence's own full stop ("in 2.445s.") is not part of the number.
  const text = /try again in ([\d.hms]+)/i.exec(message)?.[1]?.replace(/\.+$/, "");
  const fromText = text ? parseDuration(text) : null;
  return fromText === null ? null : clamp(fromText);
}

const wait = (ms: number) => {
  if (ms < 60_000) return `${Math.max(1, Math.ceil(ms / 1000))} s`;
  if (ms < 3_600_000) return `${Math.ceil(ms / 60_000)} min`;
  const h = Math.floor(ms / 3_600_000);
  const min = Math.ceil((ms % 3_600_000) / 60_000);
  return min ? `${h} h ${min} min` : `${h} h`;
};

// One place for the plain messages, so every path words a failure the same way.
// daily_cap is not here: it is our own limit, with its own message (usageCap.ts).
export function providerFailure(
  kind: Exclude<ProviderErrorKind, "daily_cap">,
  providerName: string,
  retryAfterMs: number = DEFAULT_RETRY_MS,
): ProviderError {
  switch (kind) {
    case "rate_limited":
      return new ProviderError(
        kind,
        retryAfterMs <= SHORT_LIMIT_MS
          ? `${providerName} is rate-limiting this key. Try again in ${wait(retryAfterMs)}.`
          : `${providerName}'s usage limit for this key is reached. Try again in about ${wait(retryAfterMs)}.`,
        retryAfterMs,
      );
    case "bad_key":
      return new ProviderError(kind, `${providerName} rejected the API key. Check Settings.`);
    case "provider_down":
      return new ProviderError(kind, `${providerName} is not responding right now. Try again in a minute.`);
    case "bad_output":
      return new ProviderError(kind, `${providerName} returned an unusable answer. Try again.`);
  }
}

// Maps whatever the SDK threw to a ProviderError with a plain message.
export function toProviderError(providerName: string, err: unknown, rawMessage: string): ProviderError {
  if (err instanceof APIConnectionError) return providerFailure("provider_down", providerName);
  if (err instanceof LengthFinishReasonError || err instanceof ContentFilterFinishReasonError) {
    return providerFailure("bad_output", providerName);
  }
  if (err instanceof APIError && err.status) {
    const status = err.status;
    if (status === 429) {
      return providerFailure("rate_limited", providerName, parseRetryAfter(err.headers, rawMessage) ?? DEFAULT_RETRY_MS);
    }
    if (status === 401 || status === 403) return providerFailure("bad_key", providerName);
    // 400, 404, 422: the request itself is wrong (usually the model name). Waiting will not fix it.
    if (status >= 400 && status < 500 && status !== 408 && status !== 409) {
      return new ProviderError("bad_key", `${providerName} rejected the request. Check the model and key in Settings.`);
    }
  }
  if (err instanceof APIError) return providerFailure("provider_down", providerName);
  // Not an HTTP failure: the answer arrived but could not be read (bad JSON and similar).
  return providerFailure("bad_output", providerName);
}
