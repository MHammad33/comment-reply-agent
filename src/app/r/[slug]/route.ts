import { recordClick } from "@/lib/clicks";

// Tracked link: count the click, then send the visitor to the product page.
// 302, not 301: browsers cache 301s and would skip us (and the count) next time.
export async function GET(req: Request, ctx: RouteContext<"/r/[slug]">) {
  const { slug } = await ctx.params;

  let target: string | null;
  try {
    target = await recordClick(slug, req.headers.get("user-agent"));
  } catch (err) {
    console.error(`Tracked link /r/${slug} failed`, err);
    return new Response("Something went wrong. Please try again.", {
      status: 500,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  if (!target) {
    return new Response("Link not found.", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
  return new Response(null, {
    status: 302,
    headers: { Location: target, "Cache-Control": "no-store" },
  });
}
