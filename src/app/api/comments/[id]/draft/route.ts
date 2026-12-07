import { claimedCommentId, handle, isOwnerRequest, llmConfigForRequest } from "@/lib/http";
import { processComment } from "@/lib/drafts";
import { assertCanDraft } from "@/lib/owner";

// Label and (re)draft one comment with the caller's LLM settings. A visitor
// may also regenerate the draft on their own YouTube comment from the tour.
export async function POST(_req: Request, ctx: RouteContext<"/api/comments/[id]/draft">) {
  return handle(async () => {
    const { id } = await ctx.params;
    const own = (await claimedCommentId()) === id;
    await assertCanDraft(id, own || (await isOwnerRequest()));
    return processComment(id, await llmConfigForRequest());
  });
}
