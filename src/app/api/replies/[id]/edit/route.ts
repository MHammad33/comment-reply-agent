import { z } from "zod";
import { assertRequestCanDecide, handle, readJson } from "@/lib/http";
import { editReply } from "@/lib/drafts";
import { postSoon } from "@/lib/posting/soon";
import { UNDO_MS } from "@/lib/posting/queue";

const bodySchema = z.object({ text: z.string() });

export async function POST(req: Request, ctx: RouteContext<"/api/replies/[id]/edit">) {
  return handle(async () => {
    const { id } = await ctx.params;
    await assertRequestCanDecide(id);
    const { text } = await readJson(req, bodySchema);
    const reply = await editReply(id, text, UNDO_MS);
    postSoon(reply.id, UNDO_MS);
    return reply;
  });
}
