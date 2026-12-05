import { NextResponse, after } from "next/server";
import { handle, readJson } from "@/lib/http";
import { createComment, newCommentSchema } from "@/lib/comments";
import { draftPending } from "@/lib/drafting/queue";
import { errInfo, logger } from "@/lib/log";
import { SANDBOX_COMMENT_LIMIT, rateLimit, visitorKey } from "@/lib/rateLimit";

// A visitor comments on a sandbox post (due for drafting at once, at most 5
// per visitor per 10 minutes), then nudges the drafting
// queue after the response is sent, this comment first. The live feed shows it
// arrive as "Queued", then turn "drafted".
// after() is best-effort: if it is lost (crash, redeploy, rate limit), the
// comment stays due and the next queue run drafts it.
export async function POST(req: Request) {
  const res = await handle(async () => {
    const input = await readJson(req, newCommentSchema);
    await rateLimit(visitorKey(req.headers, "sandbox-comment"), SANDBOX_COMMENT_LIMIT);
    const created = await createComment(input);
    after(async () => {
      try {
        await draftPending({ preferId: created.id, maxComments: 1 });
      } catch (err) {
        // No server key configured, or the database is down: the comment stays queued.
        logger.warn({ event: "draft.skipped", commentId: created.id, err: errInfo(err) }, "Could not start drafting");
      }
    });
    return created;
  });
  // handle() answers 200. A created resource is 201.
  return res.ok ? NextResponse.json(await res.json(), { status: 201 }) : res;
}
