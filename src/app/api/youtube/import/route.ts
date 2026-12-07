import { after } from "next/server";
import { AppError } from "@/lib/errors";
import { handle, isOwnerRequest } from "@/lib/http";
import { errInfo, logger } from "@/lib/log";
import { draftPending } from "@/lib/drafting/queue";
import { syncConnectedChannel } from "@/lib/youtube/channelSync";

// The Import now button: pulls new comments from the connected channel at
// once instead of waiting for the 5-minute job, then starts drafting them.
// Owner only, since each run spends YouTube quota.
export const maxDuration = 60;

export async function POST() {
  return handle(async () => {
    if (!(await isOwnerRequest())) throw new AppError(403, "Only the channel owner can import from YouTube.");
    const sync = await syncConnectedChannel({ now: new Date(), everyMs: 0, force: true });
    if (!sync.ran) {
      throw new AppError(409, sync.reason === "not_connected" ? "YouTube is not connected." : "YOUTUBE_API_KEY is not set on the server.");
    }
    if (sync.error) throw new AppError(502, sync.error);
    if (sync.inserted + sync.edited > 0) {
      after(async () => {
        try {
          await draftPending({ maxComments: 20, maxMs: 50_000 });
        } catch (err) {
          logger.warn({ event: "draft.skipped", err: errInfo(err) }, "Could not start drafting");
        }
      });
    }
    return { inserted: sync.inserted, edited: sync.edited, removed: sync.removed };
  });
}
