import { AppError } from "@/lib/errors";
import { handle } from "@/lib/http";
import { draftPending } from "@/lib/drafting/queue";
import { errInfo, logger } from "@/lib/log";
import { rateLimit, visitorKey, type Limit } from "@/lib/rateLimit";
import { CHECK_NOW_EVERY_MS, syncConnectedChannel } from "@/lib/youtube/channelSync";

// The Check now button (inbox and tour): looks for new, edited and deleted
// comments on the channel at once, then drafts what is new, so the answer
// already has the draft. Open to everyone, so it is held to one real check per
// 10 s across all visitors (2 quota units) and 10 presses a minute each.
export const maxDuration = 60;

const CHECK_LIMIT: Limit = { max: 10, windowMs: 60_000, what: "checks" };

export async function POST(req: Request) {
  return handle(async () => {
    await rateLimit(visitorKey(req.headers, "youtube-check"), CHECK_LIMIT);
    const sync = await syncConnectedChannel({ now: new Date(), everyMs: CHECK_NOW_EVERY_MS });
    if (!sync.ran) {
      if (sync.reason === "not_due") return { checked: true, inserted: 0, edited: 0, removed: 0 };
      throw new AppError(409, sync.reason === "not_connected" ? "YouTube isn't connected." : "YouTube checks aren't set up on the server.");
    }
    if (sync.error) throw new AppError(502, "YouTube didn't answer. Try again in a moment.");
    if (sync.inserted + sync.edited > 0) {
      try {
        await draftPending({ maxComments: 5, maxMs: 25_000 });
      } catch (err) {
        // The comments are in; the queue drafts them on its next run.
        logger.warn({ event: "draft.skipped", err: errInfo(err) }, "Could not draft after check");
      }
    }
    return { checked: true, inserted: sync.inserted, edited: sync.edited, removed: sync.removed };
  });
}
