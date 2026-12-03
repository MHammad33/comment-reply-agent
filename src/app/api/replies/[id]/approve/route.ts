import { handle } from "@/lib/http";
import { approveReply } from "@/lib/drafts";

export async function POST(_req: Request, ctx: RouteContext<"/api/replies/[id]/approve">) {
  return handle(async () => approveReply((await ctx.params).id));
}
