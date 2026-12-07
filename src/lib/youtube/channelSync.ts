import { connectDb } from "@/lib/db";
import { errInfo } from "@/lib/log";
import { ChannelConnection } from "@/models";
import { createYouTubeClient, type YouTubeChannelClient } from "./client";
import { importChannelComments } from "./import";
import { recordChannelImport } from "./connection";

// Newest comments per channel import. Re-imports stop at the first known page.
const CHANNEL_IMPORT_MAX = 200;

export type ChannelSync =
  | { ran: false; reason: "not_connected" | "not_due" | "no_api_key" }
  | { ran: true; channelId: string; inserted: number; error: string | null };

export function channelClientFromEnv(): YouTubeChannelClient | null {
  const key = process.env.YOUTUBE_API_KEY?.trim();
  return key ? createYouTubeClient(key) : null;
}

// Imports the channel saved by Connect YouTube when it is due (or now, with
// force: the Import now button). Stamps the attempt either way, so a quota
// error is not retried every minute. Never throws for an import failure:
// the error is stored and shown in Settings.
export async function syncConnectedChannel(opts: {
  now: Date;
  everyMs: number;
  force?: boolean;
  client?: YouTubeChannelClient | null;
}): Promise<ChannelSync> {
  await connectDb();
  const saved = await ChannelConnection.findById("youtube", { channelId: 1, lastImportAt: 1 }).lean();
  if (!saved) return { ran: false, reason: "not_connected" };
  const last = saved.lastImportAt?.getTime() ?? 0;
  if (!opts.force && opts.now.getTime() - last < opts.everyMs) return { ran: false, reason: "not_due" };
  const client = opts.client !== undefined ? opts.client : channelClientFromEnv();
  if (!client) return { ran: false, reason: "no_api_key" };

  try {
    const r = await importChannelComments(client, saved.channelId, { max: CHANNEL_IMPORT_MAX });
    await recordChannelImport({ at: opts.now, inserted: r.inserted, error: null });
    return { ran: true, channelId: saved.channelId, inserted: r.inserted, error: null };
  } catch (err) {
    const error = errInfo(err).message;
    await recordChannelImport({ at: opts.now, inserted: 0, error });
    return { ran: true, channelId: saved.channelId, inserted: 0, error };
  }
}
