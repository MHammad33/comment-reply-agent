import OpenAI from "openai";
import { zodResponseFormat } from "openai/helpers/zod";
import type { LlmConfig } from "./config";
import { ProviderError, toProviderError } from "./errors";
import { fakeFailure, fakeTriage } from "./fake";
import { buildMessages, type TriageInput } from "./prompt";
import { PROVIDERS } from "./providers";
import { triageSchema, type Triage } from "./schema";
import { reserveServerKeyCall } from "./usageCap";
import { logger } from "@/lib/log";

export type TriageResult = {
  triage: Triage;
  latencyMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
};

// One call: label + reason + reply, as structured output.
export async function triageComment(config: LlmConfig, input: TriageInput): Promise<TriageResult> {
  if (config.provider === "fake") {
    const failure = fakeFailure();
    if (failure) {
      logger.warn(
        { event: "llm.call", ok: false, ...callInfo(config), latencyMs: 0, kind: failure.kind, error: failure.message },
        "LLM call failed",
      );
      throw failure;
    }
    const start = performance.now();
    const triage = fakeTriage(input);
    const latencyMs = Math.round(performance.now() - start);
    logger.info({ event: "llm.call", ok: true, ...callInfo(config), latencyMs, label: triage.label }, "LLM call");
    return { triage, latencyMs, inputTokens: null, outputTokens: null };
  }

  if (config.keySource === "server") await reserveServerKeyCall();

  const client = new OpenAI({
    apiKey: config.apiKey ?? "",
    baseURL: PROVIDERS[config.provider].baseURL ?? undefined,
    timeout: 20_000,
    // One quick SDK retry for a blip (408, 409, 429, 5xx). Longer waits are the
    // drafting queue's job, so a rate limit never holds a request for a minute.
    maxRetries: 1,
  });

  const start = performance.now();
  let completion;
  try {
    completion = await client.chat.completions.parse({
      model: config.model,
      messages: buildMessages(input),
      response_format: zodResponseFormat(triageSchema, "comment_triage"),
    });
  } catch (err) {
    // The redacted provider text goes to the log. The thrown error carries a plain message.
    const raw = describeProviderError(config, err);
    const failure = toProviderError(PROVIDERS[config.provider].name, err, raw);
    logger.warn(
      {
        event: "llm.call",
        ok: false,
        ...callInfo(config),
        latencyMs: Math.round(performance.now() - start),
        kind: failure.kind,
        retryAfterMs: failure.retryAfterMs,
        error: raw,
      },
      "LLM call failed",
    );
    throw failure;
  }
  const latencyMs = Math.round(performance.now() - start);

  const message = completion.choices[0]?.message;
  if (message?.refusal) {
    logger.warn(
      { event: "llm.call", ok: false, ...callInfo(config), latencyMs, kind: "bad_output", error: `refused: ${message.refusal}` },
      "LLM refused",
    );
    throw new ProviderError("bad_output", `${PROVIDERS[config.provider].name} refused to answer this comment.`);
  }

  // Validate again: not every provider enforces the schema as strictly as OpenAI.
  const parsed = triageSchema.safeParse(message?.parsed);
  if (!parsed.success) {
    logger.warn(
      { event: "llm.call", ok: false, ...callInfo(config), latencyMs, kind: "bad_output", error: "schema mismatch" },
      "LLM output invalid",
    );
    throw new ProviderError("bad_output", `${PROVIDERS[config.provider].name} returned an unusable answer. Try again.`);
  }

  const inputTokens = completion.usage?.prompt_tokens ?? null;
  const outputTokens = completion.usage?.completion_tokens ?? null;
  logger.info(
    { event: "llm.call", ok: true, ...callInfo(config), latencyMs, inputTokens, outputTokens, label: parsed.data.label },
    "LLM call",
  );
  return { triage: parsed.data, latencyMs, inputTokens, outputTokens };
}

// Safe to log: which provider and whose key, never the key itself.
const callInfo = (config: LlmConfig) => ({
  provider: config.provider,
  model: config.model,
  keySource: config.keySource,
});

// Provider message with status, never the request (which carries the key).
function describeProviderError(config: LlmConfig, err: unknown): string {
  const name = PROVIDERS[config.provider].name;
  const raw =
    err instanceof OpenAI.APIError
      ? `${name} error${err.status ? ` ${err.status}` : ""}: ${err.message}`
      : `${name} call failed: ${err instanceof Error ? err.message : String(err)}`;
  // Some providers echo the key back in auth errors. Never pass it on.
  // Provider account ids (Groq puts one in rate-limit errors) are not for visitors either.
  let redacted = config.apiKey ? raw.split(config.apiKey).join("[redacted]") : raw;
  redacted = redacted.replace(/\b(org|proj)[-_][A-Za-z0-9]+/g, "[account]");
  return redacted.slice(0, 500);
}
