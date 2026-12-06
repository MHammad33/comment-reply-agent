import { after } from "next/server";
import { errInfo, logger } from "@/lib/log";
import { postPending } from "./queue";

// Posts the reply just approved, after the response is sent and the undo
// window is over. Best-effort: if it is lost (crash, redeploy), the reply
// stays pending and the job posts it. An undone reply is no longer pending,
// so the claim simply finds nothing.
export function postSoon(replyId: string, delayMs = 0) {
  after(async () => {
    try {
      if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
      await postPending({ preferId: replyId, maxReplies: 1 });
    } catch (err) {
      logger.warn({ event: "post.skipped", replyId, err: errInfo(err) }, "Could not start posting");
    }
  });
}
