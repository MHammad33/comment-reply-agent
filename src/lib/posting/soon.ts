import { after } from "next/server";
import { errInfo, logger } from "@/lib/log";
import { postPending } from "./queue";

// Posts the reply just approved, after the response is sent. Best-effort: if
// it is lost (crash, redeploy), the reply stays pending and the job posts it.
export function postSoon(replyId: string) {
  after(async () => {
    try {
      await postPending({ preferId: replyId, maxReplies: 1 });
    } catch (err) {
      logger.warn({ event: "post.skipped", replyId, err: errInfo(err) }, "Could not start posting");
    }
  });
}
