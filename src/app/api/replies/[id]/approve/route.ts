import { handle } from "@/lib/http";
import { approveReply } from "@/lib/drafts";
import { postSoon } from "@/lib/posting/soon";

export async function POST(_req: Request, ctx: RouteContext<"/api/replies/[id]/approve">) {
  return handle(async () => {
    const reply = await approveReply((await ctx.params).id);
    postSoon(reply.id);
    return reply;
  });
}
