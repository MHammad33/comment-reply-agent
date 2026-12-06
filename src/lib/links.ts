import { randomBytes } from "node:crypto";
import type { Types } from "mongoose";
import { conflict } from "@/lib/errors";
import { isHttpUrl } from "@/lib/brand";
import { LINK_PLACEHOLDER } from "@/lib/ai/schema";
import { Brand, Comment, Link, Post } from "@/models";

const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const SLUG_LENGTH = 8; // about 47 bits: short, and not guessable by counting up

export function newSlug(): string {
  let slug = "";
  while (slug.length < SLUG_LENGTH) {
    for (const b of randomBytes(SLUG_LENGTH * 2)) {
      // Skip bytes >= 248 so every character is equally likely.
      if (b < 248 && slug.length < SLUG_LENGTH) slug += ALPHABET[b % 62];
    }
  }
  return slug;
}

// From env, never the request Host header (spoofable, and scripts have no request).
export function appBaseUrl(): string {
  return (process.env.APP_BASE_URL?.trim() || "http://localhost:3000").replace(/\/+$/, "");
}

export const shortUrl = (slug: string) => `${appBaseUrl()}/r/${slug}`;

const LOCAL_HOST = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(:\d+)?(\/|$)/i;

// On the deployed app a tracked link must point at the public address. With
// APP_BASE_URL unset, the fallback would post localhost links into real replies.
// Returns what is wrong, or null. Local dev and tests are never blocked.
export function publicBaseUrlProblem(): string | null {
  if (process.env.NODE_ENV !== "production") return null;
  const raw = process.env.APP_BASE_URL?.trim();
  if (!raw) return "APP_BASE_URL is not set on the server, so tracked links would point at localhost.";
  if (LOCAL_HOST.test(raw)) return `APP_BASE_URL is ${raw}, which nobody outside this machine can open.`;
  return null;
}

export const hasLinkPlaceholder = (text: string) => text.includes(LINK_PLACEHOLDER);

// Length of the text once every {{link}} is swapped for a short link.
// Lets callers check limits before a link is created.
export function lengthWithLinks(text: string): number {
  const count = text.split(LINK_PLACEHOLDER).length - 1;
  const urlLength = `${appBaseUrl()}/r/`.length + SLUG_LENGTH;
  return text.length + count * (urlLength - LINK_PLACEHOLDER.length);
}

function isDuplicateKey(err: unknown, field: string): boolean {
  const e = err as { code?: number; keyPattern?: Record<string, unknown> };
  return e?.code === 11000 && !!e.keyPattern && field in e.keyPattern;
}

// Returns the reply's tracked link, creating it on first use. One link per
// reply (unique index), so a retried approval reuses the same link.
async function linkForReply(replyId: Types.ObjectId, commentId: Types.ObjectId): Promise<string> {
  const existing = await Link.findOne({ replyId }, { slug: 1 }).lean();
  if (existing) return existing.slug;

  const comment = await Comment.findById(commentId, { postId: 1, label: 1 }).lean();
  if (!comment?.label) throw conflict("This comment has no label yet, so it cannot get a tracked link.");
  const post = await Post.findById(comment.postId, { brandId: 1 }).lean();
  const brand = post ? await Brand.findById(post.brandId, { productUrl: 1 }).lean() : null;
  const targetUrl = brand?.productUrl?.trim() ?? "";
  if (!isHttpUrl(targetUrl)) {
    throw conflict(`Set a product URL in Settings first, or edit ${LINK_PLACEHOLDER} out of the reply.`);
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    const slug = newSlug();
    try {
      await Link.create({
        slug,
        // Snapshot: changing the product URL later does not move links already sent.
        targetUrl,
        replyId,
        commentId,
        postId: comment.postId,
        label: comment.label,
      });
      return slug;
    } catch (err) {
      if (isDuplicateKey(err, "replyId")) {
        // Another request created it first. Use theirs.
        const winner = await Link.findOne({ replyId }, { slug: 1 }).lean();
        if (winner) return winner.slug;
      }
      if (!isDuplicateKey(err, "slug")) throw err;
      // Slug collision: try a new one.
    }
  }
  throw new Error("Could not create a unique link slug after 3 tries");
}

// Swaps every {{link}} in the text for the reply's short link.
// Text without the placeholder is returned unchanged and creates no link.
export async function fillLinkPlaceholder(
  text: string,
  replyId: Types.ObjectId,
  commentId: Types.ObjectId,
): Promise<string> {
  if (!hasLinkPlaceholder(text)) return text;
  const problem = publicBaseUrlProblem();
  if (problem) throw conflict(`${problem} Set it to the app's public URL, or edit ${LINK_PLACEHOLDER} out of the reply.`);
  const slug = await linkForReply(replyId, commentId);
  return text.split(LINK_PLACEHOLDER).join(shortUrl(slug));
}
