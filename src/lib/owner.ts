import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { isValidObjectId } from "mongoose";
import { connectDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { Comment, Reply } from "@/models";

// The channel owner's sign-in. The live app has no accounts, and approving a
// YouTube reply posts it as the owner's channel. So anyone can read YouTube
// comments and drafts, but only the owner can decide them. Sandbox replies
// stay open to every visitor.

export const OWNER_COOKIE = "owner";
export const OWNER_COOKIE_MAX_AGE = 60 * 60 * 24 * 30;

const MIN_SECRET = 16;

export const OWNER_ONLY_MESSAGE =
  "Only the channel owner can reply on YouTube. Try it yourself on the sandbox post.";

function ownerSecret(env: Record<string, string | undefined>): string | null {
  const s = env.OWNER_SECRET?.trim();
  return s && s.length >= MIN_SECRET ? s : null;
}

// Sign-in is off until OWNER_SECRET is set.
export function ownerSignInEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return ownerSecret(env) !== null;
}

// The cookie holds an HMAC, never the secret. Changing OWNER_SECRET signs the owner out.
function sessionToken(secret: string): string {
  return createHmac("sha256", secret).update("owner-session-v1").digest("base64url");
}

// Hash both sides first, so the compare is constant time whatever the lengths.
function same(a: string, b: string): boolean {
  const x = createHash("sha256").update(a).digest();
  const y = createHash("sha256").update(b).digest();
  return timingSafeEqual(x, y);
}

// The cookie value for a correct secret, or null.
export function signInOwner(input: string, env: Record<string, string | undefined> = process.env): string | null {
  const secret = ownerSecret(env);
  if (!secret || !same(input.trim(), secret)) return null;
  return sessionToken(secret);
}

export function isOwnerToken(value: string | undefined, env: Record<string, string | undefined> = process.env): boolean {
  const secret = ownerSecret(env);
  if (!secret) {
    // Local dev with no secret: the person at the keyboard is the owner.
    return env.NODE_ENV === "development";
  }
  return !!value && same(value, sessionToken(secret));
}

// Sandbox ("fake") replies are open to all. Any real platform needs the owner.
export const needsOwner = (platform: string) => platform !== "fake";

// Throws 403 when a visitor tries to decide a reply on a real platform.
// A missing or malformed reply passes, so the action itself answers 404 or 400.
export async function assertCanDecide(replyId: string, owner: boolean): Promise<void> {
  if (owner || !isValidObjectId(replyId)) return;
  await connectDb();
  const reply = await Reply.findById(replyId, { commentId: 1 }).lean();
  if (!reply) return;
  const comment = await Comment.findById(reply.commentId, { platform: 1 }).lean();
  if (comment && needsOwner(comment.platform)) throw new AppError(403, OWNER_ONLY_MESSAGE);
}

// The same check for Draft reply and Regenerate, which act on a comment.
export async function assertCanDraft(commentId: string, owner: boolean): Promise<void> {
  if (owner || !isValidObjectId(commentId)) return;
  await connectDb();
  const comment = await Comment.findById(commentId, { platform: 1 }).lean();
  if (comment && needsOwner(comment.platform)) throw new AppError(403, OWNER_ONLY_MESSAGE);
}
