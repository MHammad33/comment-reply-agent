import { after, connection } from "next/server";
import { claimedCommentId, handle, isOwnerRequest } from "@/lib/http";
import { demoVideo } from "@/lib/demoVideo";
import { draftPending } from "@/lib/drafting/queue";
import { errInfo, logger } from "@/lib/log";
import { getTourComment } from "@/lib/tour";
import { newYouTubeComments } from "@/lib/tourClaim";
import { TOUR_CHECK_EVERY_MS, syncConnectedChannel } from "@/lib/youtube/channelSync";
import { youTubeStatus } from "@/lib/youtube/connection";

// GET /api/tour?since=<iso>&skip=<id,id>: what the walkthrough needs to draw
// its steps. Public and read only: everything here is already in the inbox.
// - comment: the visitor's claimed comment, followed through the loop;
// - candidates: YouTube comments that arrived since the tour started, until
//   the visitor says which one is theirs;
// - lastCheckAt: when the channel was last checked, so the wait shows progress.
export async function GET(req: Request) {
  // Per request, never at build time (outside handle(), so Next.js can bail out).
  await connection();
  return handle(async () => {
    const params = new URL(req.url).searchParams;
    const now = new Date();
    const since = new Date(params.get("since") ?? "");
    const skip = (params.get("skip") ?? "").split(",").filter(Boolean).slice(0, 20);
    const [owner, claimed, youtube] = await Promise.all([isOwnerRequest(), claimedCommentId(), youTubeStatus()]);
    const channelId = youtube.connected?.channelId ?? null;
    const waitingForComment = !claimed && channelId !== null && !Number.isNaN(since.getTime());
    const [video, comment, candidates] = await Promise.all([
      demoVideo(channelId),
      claimed ? getTourComment(claimed) : null,
      waitingForComment ? newYouTubeComments(since, skip, now) : [],
    ]);
    // Someone is waiting for their comment: check YouTube sooner than the
    // usual minute, after this response. The claim in syncConnectedChannel
    // keeps it to one check per 15 s however many tabs ask.
    if (waitingForComment && !owner && candidates.length === 0) {
      after(async () => {
        try {
          const s = await syncConnectedChannel({ now: new Date(), everyMs: TOUR_CHECK_EVERY_MS });
          if (s.ran && s.inserted + s.edited > 0) await draftPending({ maxComments: 5, maxMs: 20_000 });
        } catch (err) {
          logger.warn({ event: "tour.check_failed", err: errInfo(err) }, "Tour YouTube check failed");
        }
      });
    }
    return { owner, connected: channelId !== null, video, comment, candidates, lastCheckAt: youtube.connected?.lastImportAt ?? null };
  });
}
