import { handle, llmConfigForRequest } from "@/lib/http";
import { processComment } from "@/lib/drafts";

// Label and (re)draft one comment with the caller's LLM settings.
export async function POST(_req: Request, ctx: RouteContext<"/api/comments/[id]/draft">) {
  return handle(async () => {
    const { id } = await ctx.params;
    return processComment(id, await llmConfigForRequest());
  });
}
