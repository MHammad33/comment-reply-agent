import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

// AES-256-GCM: encrypts and authenticates, so a tampered cookie fails to decrypt.
// Format: base64url(iv).base64url(authTag).base64url(ciphertext)

function key(): Buffer {
  const secret = process.env.KEY_ENCRYPTION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("KEY_ENCRYPTION_SECRET is missing or too short. See .env.example.");
  }
  return Buffer.from(hkdfSync("sha256", secret, "", "comment-reply-agent/byok-cookie", 32));
}

export function encrypt(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, data].map((b) => b.toString("base64url")).join(".");
}

// Returns null for anything malformed or tampered with.
export function decrypt(token: string): string | null {
  try {
    const [iv, tag, data] = token.split(".").map((p) => Buffer.from(p, "base64url"));
    if (!iv || !tag || !data || iv.length !== 12 || tag.length !== 16) return null;
    const decipher = createDecipheriv("aes-256-gcm", key(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
