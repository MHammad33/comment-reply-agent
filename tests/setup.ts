import { afterEach, beforeEach } from "vitest";

// Safe defaults for every test. Nothing here comes from .env.local, so tests
// never pick up a real LLM key or the dev database.
process.env.LLM_PROVIDER = "fake";
process.env.LLM_MODEL = "";
delete process.env.GEMINI_API_KEY;
delete process.env.GROQ_API_KEY;
delete process.env.OPENAI_API_KEY;
delete process.env.YOUTUBE_API_KEY;
delete process.env.YOUTUBE_WATCH_VIDEO_IDS;
delete process.env.GOOGLE_OAUTH_CLIENT_ID;
delete process.env.GOOGLE_OAUTH_CLIENT_SECRET;
delete process.env.YOUTUBE_REFRESH_TOKEN;
delete process.env.YOUTUBE_CHANNEL_ID;
process.env.APP_BASE_URL = "http://localhost:3000";
process.env.KEY_ENCRYPTION_SECRET = "test-secret-test-secret-test-secret-0123456789";
process.env.MONGODB_URI = ""; // integration tests set this from MONGODB_URI_TEST

// No test may reach a real API. Anything other than localhost fails the test.
const realFetch = globalThis.fetch;
let blocked: string[] = [];
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    blocked.push(url.hostname);
    throw new Error(`Test tried to call ${url.hostname}. Tests must not use the network.`);
  }
  return realFetch(input, init);
}) as typeof fetch;

beforeEach(() => {
  blocked = [];
});
afterEach(() => {
  if (blocked.length) throw new Error(`Network calls attempted: ${blocked.join(", ")}`);
});
