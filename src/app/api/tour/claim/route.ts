import { NextResponse } from "next/server";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { rateLimit, visitorKey } from "@/lib/rateLimit";
import { CLAIM_TTL_MS, TOUR_CLAIM_COOKIE, TOUR_CLAIM_LIMIT, claimComment, sealClaim } from "@/lib/tourClaim";

const bodySchema = z.object({ commentId: z.string().min(1).max(64) });

// POST /api/tour/claim: a visitor on the tour says "this YouTube comment is
// mine". They may then approve its draft once (src/lib/tourClaim.ts).
export async function POST(req: Request) {
  let cookie: string | null = null;
  const res = await handle(async () => {
    const { commentId } = await readJson(req, bodySchema);
    await rateLimit(visitorKey(req.headers, "tour-claim"), TOUR_CLAIM_LIMIT);
    const now = new Date();
    if (!(await claimComment(commentId, now))) {
      throw new AppError(409, "That comment can't be picked. Pick the one you just posted.");
    }
    cookie = sealClaim(commentId, now);
    return { ok: true };
  });
  if (res.ok && cookie) {
    res.cookies.set(TOUR_CLAIM_COOKIE, cookie, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: CLAIM_TTL_MS / 1000,
    });
  }
  return res;
}

// DELETE /api/tour/claim: starting the tour again forgets the old comment, so
// it always begins at step 1.
export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(TOUR_CLAIM_COOKIE);
  return res;
}
