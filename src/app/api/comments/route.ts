import { NextResponse, after } from "next/server";
import { handle, llmConfigForRequest, readJson } from "@/lib/http";
import { createComment, newCommentSchema } from "@/lib/comments";
import { processComment } from "@/lib/drafts";
import { errInfo, logger } from "@/lib/log";

// Adds a test comment, then drafts it after the response is sent.
// The live feed shows it arrive as "new", then turn "drafted".
export async function POST(req: Request) {
  const res = await handle(async () => {
    const created = await createComment(await readJson(req, newCommentSchema));

    // Resolve the key now, while the request cookies are still readable.
    // No key configured: the comment stays "new" and can be drafted by hand.
    let config: Awaited<ReturnType<typeof llmConfigForRequest>> | null = null;
    try {
      config = await llmConfigForRequest();
    } catch (err) {
      logger.warn({ event: "draft.skipped", commentId: created.id, err: errInfo(err) }, "Not drafting new comment: no LLM config");
    }
    if (config) {
      const llm = config;
      after(async () => {
        try {
          await processComment(created.id, llm);
        } catch (err) {
          // processComment already saved the error on the comment.
          logger.warn({ event: "draft.failed", commentId: created.id, err: errInfo(err) }, "Background draft failed");
        }
      });
    }
    return created;
  });
  // handle() answers 200. A created resource is 201.
  return res.ok ? NextResponse.json(await res.json(), { status: 201 }) : res;
}
