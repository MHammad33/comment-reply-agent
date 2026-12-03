import type { ProviderId } from "@/models/constants";

export type ProviderInfo = {
  id: ProviderId;
  name: string;
  // OpenAI-compatible Chat Completions endpoint. Null for the fake provider.
  baseURL: string | null;
  defaultModel: string;
  // Env var holding the server's key for this provider.
  envKey: string | null;
};

// Model ids checked against each provider's docs on 2026-12-03.
// Adding a provider that speaks the Chat Completions format is one entry here.
export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  gemini: {
    id: "gemini",
    name: "Google Gemini",
    baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
    defaultModel: "gemini-3.5-flash-lite",
    envKey: "GEMINI_API_KEY",
  },
  groq: {
    id: "groq",
    name: "Groq",
    baseURL: "https://api.groq.com/openai/v1",
    defaultModel: "openai/gpt-oss-20b",
    envKey: "GROQ_API_KEY",
  },
  openai: {
    id: "openai",
    name: "OpenAI",
    baseURL: "https://api.openai.com/v1",
    defaultModel: "gpt-6-luna",
    envKey: "OPENAI_API_KEY",
  },
  fake: {
    id: "fake",
    name: "Fake (offline, for dev and tests)",
    baseURL: null,
    defaultModel: "fake-rules-v1",
    envKey: null,
  },
};

export function isProviderId(value: unknown): value is ProviderId {
  return typeof value === "string" && value in PROVIDERS;
}
