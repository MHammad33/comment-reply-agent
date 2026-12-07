import { NextResponse, connection } from "next/server";
import { listSandboxPosts } from "@/lib/sandbox";
import { errInfo, logger } from "@/lib/log";

// /sandbox opens the first sandbox post (the first seeded post).
export async function GET(req: Request) {
  // Per request, never at build time (and outside the try, so Next.js can bail out).
  await connection();
  try {
    const [first] = await listSandboxPosts();
    if (first) return NextResponse.redirect(new URL(`/sandbox/${first.id}`, req.url), 307);
  } catch (err) {
    logger.error({ event: "page.error", page: "/sandbox", err: errInfo(err) }, "Failed to load sandbox posts");
  }
  return new NextResponse("No sandbox posts yet. Run npm run seed.", { status: 404 });
}
