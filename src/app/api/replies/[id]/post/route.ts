import { assertRequestCanDecide, handle } from "@/lib/http";
import { retryPosting } from "@/lib/posting/queue";
import { postSoon } from "@/lib/posting/soon";

// The Retry posting button.
export async function POST(_req: Request, ctx: RouteContext<"/api/replies/[id]/post">) {
  return handle(async () => {
    const { id } = await ctx.params;
    await assertRequestCanDecide(id);
    const reply = await retryPosting(id);
    postSoon(reply.id);
    return reply;
  });
}
