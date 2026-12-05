import { z } from "zod";
import { PROVIDER_IDS, type KeySource, type ProviderId } from "@/models/constants";
import { decrypt, encrypt } from "@/lib/crypto";
import { badRequest } from "@/lib/errors";
import { PROVIDERS, isProviderId } from "./providers";

// What a visitor chose on /settings. Lives only in their encrypted cookie.
export const visitorSettingsSchema = z.object({
  provider: z.enum(PROVIDER_IDS),
  model: z.string().trim().max(100).optional(),
  apiKey: z.string().trim().min(8).max(500).optional(),
});
export type VisitorSettings = z.infer<typeof visitorSettingsSchema>;

// Everything needed to make one call. apiKey never leaves the server.
export type LlmConfig = {
  provider: ProviderId;
  model: string;
  apiKey: string | null;
  keySource: KeySource;
};

export const VISITOR_COOKIE = "llm_settings";

export function sealVisitorSettings(settings: VisitorSettings): string {
  return encrypt(JSON.stringify(settings));
}

// Null for a missing, tampered or outdated cookie.
export function openVisitorSettings(token: string | undefined): VisitorSettings | null {
  if (!token) return null;
  const json = decrypt(token);
  if (!json) return null;
  try {
    const parsed = visitorSettingsSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function serverProvider(): ProviderId {
  const p = process.env.LLM_PROVIDER?.trim();
  return isProviderId(p) ? p : "gemini";
}

// Name for messages about automatic drafting, which always uses the server's provider.
export function serverProviderName(): string {
  const id = serverProvider();
  return id === "fake" ? "the fake provider" : PROVIDERS[id].name;
}

// Visitor key first, then the server key for that provider.
export function resolveLlmConfig(visitor: VisitorSettings | null): LlmConfig {
  const provider = visitor?.provider ?? serverProvider();
  const info = PROVIDERS[provider];

  const serverModel = provider === serverProvider() ? process.env.LLM_MODEL?.trim() : undefined;
  const model = visitor?.model || serverModel || info.defaultModel;

  if (provider === "fake") {
    return { provider, model, apiKey: null, keySource: "none" };
  }
  if (visitor?.apiKey) {
    return { provider, model, apiKey: visitor.apiKey, keySource: "visitor" };
  }
  const serverKey = info.envKey ? process.env[info.envKey]?.trim() : undefined;
  if (serverKey) {
    return { provider, model, apiKey: serverKey, keySource: "server" };
  }
  throw badRequest(
    `No API key for ${info.name}. Add one in Settings, or set ${info.envKey} in .env.local.`,
  );
}

// Safe to show in the UI: never the key, only its last 4 characters.
export function describeVisitorSettings(visitor: VisitorSettings | null) {
  return {
    provider: visitor?.provider ?? null,
    model: visitor?.model ?? null,
    keyHint: visitor?.apiKey ? `ends in ${visitor.apiKey.slice(-4)}` : null,
  };
}
