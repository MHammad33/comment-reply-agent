import { z } from "zod";
import { decrypt, encrypt } from "@/lib/crypto";
import { appBaseUrl } from "@/lib/links";

// The browser half of Connect YouTube. Between the redirect to Google and the
// callback, the state and PKCE verifier wait in a short-lived encrypted cookie.
// state stops a forged callback; the verifier makes a stolen code useless.

export const FLOW_COOKIE = "yt_connect";
export const FLOW_MAX_AGE_S = 10 * 60;
export const CALLBACK_PATH = "/api/youtube/callback";

const flowSchema = z.object({ state: z.string(), verifier: z.string(), at: z.number() });
export type Flow = z.infer<typeof flowSchema>;

// From APP_BASE_URL, never the Host header, and it must match a redirect URI
// registered on the Google OAuth client (Web application).
export const redirectUri = () => `${appBaseUrl()}${CALLBACK_PATH}`;

export const sealFlow = (flow: Flow) => encrypt(JSON.stringify(flow));

// Null when missing, tampered with or older than 10 minutes.
export function openFlow(value: string | undefined, now = Date.now()): Flow | null {
  if (!value) return null;
  const json = decrypt(value);
  if (!json) return null;
  try {
    const flow = flowSchema.parse(JSON.parse(json));
    return now - flow.at <= FLOW_MAX_AGE_S * 1000 ? flow : null;
  } catch {
    return null;
  }
}

// Outcomes shown on the Settings card after the round trip.
export const CONNECT_RESULTS = {
  connected: "YouTube connected. Comments from all your videos will come in within a few minutes.",
  owner_only: "Only the channel owner can connect YouTube. Sign in as the owner first.",
  not_configured: "YouTube isn't set up on this server yet (Google OAuth client missing).",
  denied: "You cancelled on Google's page, so nothing was connected.",
  scope: "Google didn't grant permission to manage comments. Try again and tick the YouTube permission.",
  expired: "The connect link expired or came from another browser. Try again.",
  error: "Google refused the connection. Try again in a minute.",
  disconnected: "YouTube disconnected.",
} as const;
export type ConnectResult = keyof typeof CONNECT_RESULTS;

export const settingsUrl = (req: Request, result: ConnectResult) =>
  new URL(`/settings?youtube=${result}#youtube`, req.url);
