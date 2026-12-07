import { cookies } from "next/headers";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { handle, readJson } from "@/lib/http";
import { OWNER_COOKIE, OWNER_COOKIE_MAX_AGE, ownerSignInEnabled, signInOwner } from "@/lib/owner";
import { OWNER_SIGN_IN_LIMIT, rateLimit, visitorKey } from "@/lib/rateLimit";
import { logger } from "@/lib/log";

const bodySchema = z.object({ secret: z.string().max(200) });

// Owner sign-in: the OWNER_SECRET in, a signed httpOnly cookie out.
// 5 tries per visitor per 10 minutes.
export async function POST(req: Request) {
  return handle(async () => {
    if (!ownerSignInEnabled()) throw new AppError(404, "Owner sign-in is not set up on this server.");
    await rateLimit(visitorKey(req.headers, "owner-sign-in"), OWNER_SIGN_IN_LIMIT);
    const { secret } = await readJson(req, bodySchema);
    const token = signInOwner(secret);
    if (!token) {
      logger.warn({ event: "owner.sign_in_failed" }, "Wrong owner secret");
      throw new AppError(401, "That's not the owner secret.");
    }
    (await cookies()).set(OWNER_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: OWNER_COOKIE_MAX_AGE,
    });
    logger.info({ event: "owner.signed_in" }, "Owner signed in");
    return { owner: true };
  });
}

export async function DELETE() {
  return handle(async () => {
    (await cookies()).delete(OWNER_COOKIE);
    return { owner: false };
  });
}
