import { handle } from "@/lib/http";
import { rejectReply } from "@/lib/drafts";

export async function POST(_req: Request, ctx: RouteContext<"/api/replies/[id]/reject">) {
  return handle(async () => rejectReply((await ctx.params).id));
}
