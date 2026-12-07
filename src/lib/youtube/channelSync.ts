import { connectDb } from "@/lib/db";
import { errInfo } from "@/lib/log";
import { ChannelConnection } from "@/models";
import { createYouTubeClient, type YouTubeChannelClient } from "./client";
import { importChannelComments } from "./import";
import { recordChannelImport } from "./connection";
import { refreshOpenComments } from "./changes";

// Newest comments per channel import. Re-imports stop at the first known page.
const CHANNEL_IMPORT_MAX = 200;
// How often the connected channel is checked: by the background job, and by
// the inbox's live-update stream while someone has it open. A check with
// nothing new is 1 quota unit, so at most 1,440 of the 10,000 daily units.
export const CHANNEL_IMPORT_EVERY_MS = 60_000;
// While a visitor on the tour waits for their comment, the tour checks this
// often instead (2 quota units a check, only while someone is waiting).
export const TOUR_CHECK_EVERY_MS = 15_000;
// Check now (anyone can press it): at most one real check per 10 s.
export const CHECK_NOW_EVERY_MS = 10_000;

export type ChannelSync =
  | { ran: false; reason: "not_connected" | "not_due" | "no_api_key" }
  | { ran: true; channelId: string; inserted: number; removed: number; edited: number; error: string | null };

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
  const client = opts.client !== undefined ? opts.client : channelClientFromEnv();
  if (!client) return { ran: false, reason: "no_api_key" };

  // Claim this run atomically: stamp lastImportAt only if it is still due.
  // Several open inboxes and the job can all ask; exactly one imports.
  if (!opts.force) {
    const dueBefore = new Date(opts.now.getTime() - opts.everyMs);
    const claimed = await ChannelConnection.updateOne(
      { _id: "youtube", $or: [{ lastImportAt: null }, { lastImportAt: { $lte: dueBefore } }] },
      { $set: { lastImportAt: opts.now } },
    );
    if (claimed.modifiedCount === 0) return { ran: false, reason: "not_due" };
  }

  try {
    const r = await importChannelComments(client, saved.channelId, { max: CHANNEL_IMPORT_MAX });
    // Then catch edits and deletions on comments still waiting for a decision.
    const changes = await refreshOpenComments(client, opts.now);
    await recordChannelImport({ at: opts.now, inserted: r.inserted, error: null });
    return { ran: true, channelId: saved.channelId, inserted: r.inserted, removed: changes.removed, edited: changes.edited, error: null };
  } catch (err) {
    const error = errInfo(err).message;
    await recordChannelImport({ at: opts.now, inserted: 0, error });
    return { ran: true, channelId: saved.channelId, inserted: 0, removed: 0, edited: 0, error };
  }
}
