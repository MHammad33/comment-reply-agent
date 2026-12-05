import { createHash, timingSafeEqual } from "node:crypto";

export const JOB_SECRET_HEADER = "x-job-secret";

// True only when JOB_SECRET is set and the header matches it.
// Hashing first gives equal-length buffers, so the compare is constant-time
// and does not leak the secret's length.
export function isJobAuthorized(header: string | null, secret = process.env.JOB_SECRET): boolean {
  if (!secret || !header) return false;
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(header), digest(secret));
}
