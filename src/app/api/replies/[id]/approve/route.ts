import { handle } from "@/lib/http";
import { approveReply } from "@/lib/drafts";
import { postSoon } from "@/lib/posting/soon";
import { UNDO_MS } from "@/lib/posting/queue";

export async function POST(_req: Request, ctx: RouteContext<"/api/replies/[id]/approve">) {
  return handle(async () => {
    const reply = await approveReply((await ctx.params).id, UNDO_MS);
    postSoon(reply.id, UNDO_MS);
    return reply;
  });
}
