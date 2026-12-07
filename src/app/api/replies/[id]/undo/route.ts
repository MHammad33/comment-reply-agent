import { assertRequestCanDecide, handle } from "@/lib/http";
import { undoDecision } from "@/lib/drafts";

// Takes an approval back during the undo window, before posting starts.
export async function POST(_req: Request, ctx: RouteContext<"/api/replies/[id]/undo">) {
  return handle(async () => {
    const { id } = await ctx.params;
    await assertRequestCanDecide(id);
    return undoDecision(id);
  });
}
