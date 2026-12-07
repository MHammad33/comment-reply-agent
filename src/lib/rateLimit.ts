import { createHmac } from "node:crypto";
import { connectDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { RateCounter } from "@/models";

// Who is asking, without storing their IP: an HMAC of it with the server secret.
// The last x-forwarded-for entry is the one Google's front end added (Cloud
// Run), so a visitor cannot pick their own key by sending the header.
export function visitorKey(headers: Headers, scope: string): string {
  const secret = process.env.KEY_ENCRYPTION_SECRET;
  if (!secret) throw new Error("KEY_ENCRYPTION_SECRET is missing. See .env.example.");
  const forwarded = headers.get("x-forwarded-for") ?? "";
  const ip = forwarded.split(",").map((s) => s.trim()).filter(Boolean).at(-1) ?? "local";
  return `${scope}:${createHmac("sha256", secret).update(ip).digest("base64url").slice(0, 22)}`;
}

// what: the plural noun in the 429 message ("comments", "sign-in attempts").
export type Limit = { max: number; windowMs: number; what?: string };

// Counts one request in the current window. Throws a 429 past the limit.
// $inc with upsert is atomic, so parallel requests cannot all slip through.
export async function rateLimit(key: string, limit: Limit, now = new Date()): Promise<void> {
  await connectDb();
  const start = Math.floor(now.getTime() / limit.windowMs) * limit.windowMs;
  const expiresAt = new Date(start + limit.windowMs);
  const doc = await RateCounter.findOneAndUpdate(
    { _id: `${key}:${start}` },
    { $inc: { count: 1 }, $setOnInsert: { expiresAt } },
    { upsert: true, returnDocument: "after" },
  ).lean();
  if (doc!.count > limit.max) {
    const minutes = Math.max(1, Math.ceil((expiresAt.getTime() - now.getTime()) / 60_000));
    throw new AppError(429, `Too many ${limit.what ?? "comments"} from you. Try again in ${minutes} min.`);
  }
}

export const SANDBOX_COMMENT_LIMIT: Limit = { max: 5, windowMs: 10 * 60_000 };
export const OWNER_SIGN_IN_LIMIT: Limit = { max: 5, windowMs: 10 * 60_000, what: "sign-in attempts" };
