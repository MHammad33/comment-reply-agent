import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";

// The owner's YouTube login, for posting replies. Set up once with
// `npm run youtube:connect`, kept in env (Secret Manager once deployed).
// The refresh token is never logged, printed or put in an error message.

export const YOUTUBE_SCOPE = "https://www.googleapis.com/auth/youtube.force-ssl";
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const TIMEOUT_MS = 15_000;

export type OAuthClient = { clientId: string; clientSecret: string };
export type YouTubeConnection = OAuthClient & { refreshToken: string; channelId: string };

export function oauthClientFromEnv(env: Record<string, string | undefined> = process.env): OAuthClient | null {
  const clientId = env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

// Null when any piece is missing: YouTube replies are then "not connected".
export function youtubeConnectionFromEnv(env: Record<string, string | undefined> = process.env): YouTubeConnection | null {
  const client = oauthClientFromEnv(env);
  const refreshToken = env.YOUTUBE_REFRESH_TOKEN?.trim();
  const channelId = env.YOUTUBE_CHANNEL_ID?.trim();
  return client && refreshToken && channelId ? { ...client, refreshToken, channelId } : null;
}

// Why Google refused, e.g. "invalid_grant" (refresh token expired or revoked).
export class OAuthError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number | null = null,
  ) {
    super(message);
    this.name = "OAuthError";
  }
}

// PKCE: the code is useless without the verifier, which never leaves this process.
export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

export function authUrl(client: OAuthClient, redirectUri: string, state: string, challenge: string): string {
  const params = new URLSearchParams({
    client_id: client.clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: YOUTUBE_SCOPE,
    // offline + consent: Google returns a refresh token every time, even on a reconnect.
    access_type: "offline",
    prompt: "consent",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  return `${AUTH_URL}?${params}`;
}

const tokenSchema = z.object({
  access_token: z.string(),
  expires_in: z.number(),
  refresh_token: z.string().optional(),
  scope: z.string().optional(),
});
const tokenErrorSchema = z.object({ error: z.string(), error_description: z.string().optional() });

async function tokenRequest(body: Record<string, string>, fetchImpl: typeof fetch) {
  let res: Response;
  try {
    res = await fetchImpl(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new OAuthError("network", `Could not reach Google: ${err instanceof Error ? err.message : String(err)}`);
  }
  const json = await res.json().catch(() => null);
  if (res.ok) return tokenSchema.parse(json);
  const e = tokenErrorSchema.safeParse(json);
  const code = e.success ? e.data.error : `http${res.status}`;
  // error_description is Google's text; it never contains the token we sent.
  throw new OAuthError(code, e.success && e.data.error_description ? `${code}: ${e.data.error_description}` : code, res.status);
}

export async function exchangeCode(
  client: OAuthClient,
  code: string,
  redirectUri: string,
  verifier: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ refreshToken: string; accessToken: string; scope: string }> {
  const t = await tokenRequest(
    {
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      client_id: client.clientId,
      client_secret: client.clientSecret,
      code_verifier: verifier,
    },
    fetchImpl,
  );
  if (!t.refresh_token) throw new OAuthError("no_refresh_token", "Google returned no refresh token. Remove the app's access in your Google account and run this again.");
  return { refreshToken: t.refresh_token, accessToken: t.access_token, scope: t.scope ?? "" };
}

export type AccessTokenSource = { get(): Promise<string> };

// Access tokens last about an hour. Cached until a minute before they expire;
// parallel callers share one refresh.
export function accessTokenSource(
  conn: YouTubeConnection,
  fetchImpl: typeof fetch = fetch,
  now: () => number = Date.now,
): AccessTokenSource {
  let cached: { token: string; until: number } | null = null;
  let inflight: Promise<string> | null = null;
  return {
    async get() {
      if (cached && now() < cached.until) return cached.token;
      inflight ??= tokenRequest(
        {
          grant_type: "refresh_token",
          refresh_token: conn.refreshToken,
          client_id: conn.clientId,
          client_secret: conn.clientSecret,
        },
        fetchImpl,
      )
        .then((t) => {
          cached = { token: t.access_token, until: now() + (t.expires_in - 60) * 1000 };
          return t.access_token;
        })
        .finally(() => {
          inflight = null;
        });
      return inflight;
    },
  };
}

const channelsSchema = z.object({
  items: z.array(z.object({ id: z.string(), snippet: z.object({ title: z.string() }) })).optional(),
});

// The channel this login posts as.
export async function myChannel(accessToken: string, fetchImpl: typeof fetch = fetch): Promise<{ id: string; title: string }> {
  const res = await fetchImpl("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new OAuthError(`http${res.status}`, `Could not read your channel (HTTP ${res.status}).`, res.status);
  const ch = channelsSchema.parse(await res.json()).items?.[0];
  if (!ch) throw new OAuthError("no_channel", "This Google account has no YouTube channel. Create one, then run this again.");
  return { id: ch.id, title: ch.snippet.title };
}

// Sets KEY=value lines in a .env file's text, keeping everything else as is.
// Values are written bare: tokens and ids contain no spaces, quotes or #.
export function upsertEnv(content: string, updates: Record<string, string>): string {
  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content.length ? content.split(/\r?\n/) : [];
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  for (const [key, value] of Object.entries(updates)) {
    if (!/^[A-Za-z0-9._\-/+=]+$/.test(value)) throw new Error(`Refusing to write an unexpected value for ${key}.`);
    const i = lines.findIndex((l) => new RegExp(`^\s*(export\s+)?${key}\s*=`).test(l));
    if (i >= 0) lines[i] = `${key}=${value}`;
    else lines.push(`${key}=${value}`);
  }
  return lines.join(eol) + eol;
}
