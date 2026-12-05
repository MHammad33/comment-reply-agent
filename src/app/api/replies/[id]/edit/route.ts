import { z } from "zod";
import { handle, readJson } from "@/lib/http";
import { editReply } from "@/lib/drafts";
import { postSoon } from "@/lib/posting/soon";

const bodySchema = z.object({ text: z.string() });

export async function POST(req: Request, ctx: RouteContext<"/api/replies/[id]/edit">) {
  return handle(async () => {
    const { text } = await readJson(req, bodySchema);
    const reply = await editReply((await ctx.params).id, text);
    postSoon(reply.id);
    return reply;
  });
}
