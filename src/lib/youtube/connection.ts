import { connectDb } from "@/lib/db";
import { decrypt, encrypt } from "@/lib/crypto";
import { errInfo, logger } from "@/lib/log";
import { ChannelConnection } from "@/models";
import { oauthClientFromEnv, youtubeConnectionFromEnv, type YouTubeConnection } from "./oauth";

// Where the owner's YouTube login lives. Connect YouTube in Settings saves it
// in Mongo, token encrypted. The env vars from `npm run youtube:connect` still
// work as a fallback, so nothing set up the old way breaks.

const ID = "youtube";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";

export type ConnectionSource = "settings" | "env";

// The login to post with and import from, or null when not connected.
export async function getYouTubeConnection(): Promise<(YouTubeConnection & { source: ConnectionSource }) | null> {
  const client = oauthClientFromEnv();
  if (client) {
    await connectDb();
    const doc = await ChannelConnection.findById(ID).lean();
    const refreshToken = doc ? decrypt(doc.refreshTokenEnc) : null;
    if (doc && refreshToken) return { ...client, refreshToken, channelId: doc.channelId, source: "settings" };
    if (doc) logger.warn({ event: "youtube.connection_unreadable" }, "Saved YouTube login could not be decrypted");
  }
  const env = youtubeConnectionFromEnv();
  return env ? { ...env, source: "env" } : null;
}

export async function saveYouTubeConnection(input: { channelId: string; channelTitle: string; refreshToken: string }) {
  await connectDb();
  await ChannelConnection.findByIdAndUpdate(
    ID,
    {
      _id: ID,
      channelId: input.channelId,
      channelTitle: input.channelTitle,
      refreshTokenEnc: encrypt(input.refreshToken),
      connectedAt: new Date(),
      lastImportAt: null,
      lastImportInserted: 0,
      lastImportError: null,
    },
    { upsert: true },
  );
  logger.info({ event: "youtube.connected", channelId: input.channelId }, "YouTube channel connected");
}

// Forgets the saved login and asks Google to revoke it. Revoking is
// best-effort: the token is gone from here either way.
export async function disconnectYouTube(fetchImpl: typeof fetch = fetch): Promise<void> {
  await connectDb();
  const doc = await ChannelConnection.findByIdAndDelete(ID).lean();
  const token = doc ? decrypt(doc.refreshTokenEnc) : null;
  if (!token) return;
  try {
    await fetchImpl(REVOKE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    logger.warn({ event: "youtube.revoke_failed", err: errInfo(err) }, "Could not revoke the YouTube login");
  }
  logger.info({ event: "youtube.disconnected", channelId: doc!.channelId }, "YouTube channel disconnected");
}

export async function recordChannelImport(outcome: { at: Date; inserted: number; error: string | null }) {
  await connectDb();
  await ChannelConnection.updateOne(
    { _id: ID },
    { $set: { lastImportAt: outcome.at, lastImportInserted: outcome.inserted, lastImportError: outcome.error } },
  );
}

// What Settings shows. Safe for any visitor: no token, no secrets.
export type YouTubeStatus = {
  // GOOGLE_OAUTH_CLIENT_ID / _SECRET and YOUTUBE_API_KEY are set on the server.
  configured: boolean;
  missing: string[];
  connected: null | {
    source: ConnectionSource;
    channelId: string;
    channelTitle: string | null;
    connectedAt: string | null;
    lastImportAt: string | null;
    lastImportInserted: number;
    lastImportError: string | null;
  };
};

export async function youTubeStatus(env: Record<string, string | undefined> = process.env): Promise<YouTubeStatus> {
  const missing = ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "YOUTUBE_API_KEY"].filter((k) => !env[k]?.trim());
  await connectDb();
  const doc = await ChannelConnection.findById(ID).lean();
  if (doc) {
    return {
      configured: missing.length === 0,
      missing,
      connected: {
        source: "settings",
        channelId: doc.channelId,
        channelTitle: doc.channelTitle,
        connectedAt: doc.connectedAt.toISOString(),
        lastImportAt: doc.lastImportAt?.toISOString() ?? null,
        lastImportInserted: doc.lastImportInserted ?? 0,
        lastImportError: doc.lastImportError ?? null,
      },
    };
  }
  const fromEnv = youtubeConnectionFromEnv(env);
  return {
    configured: missing.length === 0,
    missing,
    connected: fromEnv
      ? {
          source: "env",
          channelId: fromEnv.channelId,
          channelTitle: null,
          connectedAt: null,
          lastImportAt: null,
          lastImportInserted: 0,
          lastImportError: null,
        }
      : null,
  };
}
