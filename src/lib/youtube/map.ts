import type { YouTubeThread } from "./client";

const ID_RE = /^[A-Za-z0-9_-]{11}$/;
export const MAX_COMMENT_CHARS = 5000;

// Accepts a bare 11-character id or a watch, youtu.be, shorts, embed or live URL.
// Null when no video id can be found.
export function parseVideoId(input: string): string | null {
  const value = input.trim();
  if (ID_RE.test(value)) return value;

  let url: URL;
  try {
    url = new URL(value.startsWith("http") ? value : `https://${value}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m|music)\./, "");
  let id: string | null = null;
  if (host === "youtu.be") {
    id = url.pathname.split("/")[1] ?? null;
  } else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    id = url.searchParams.get("v");
    const m = url.pathname.match(/^\/(shorts|embed|live|v)\/([^/?#]+)/);
    if (!id && m) id = m[2];
  }
  return id && ID_RE.test(id) ? id : null;
}

export const videoUrl = (videoId: string) => `https://www.youtube.com/watch?v=${videoId}`;

export type MappedComment = {
  externalId: string;
  authorName: string;
  text: string;
  publishedAt: Date;
};

export type SkipReason = "own_channel" | "empty" | "too_long";

// One thread's top-level comment to our comment fields, or why it is skipped.
// Replies are never imported (top-level only, see the Day 4 design).
export function mapThread(
  thread: YouTubeThread,
  videoChannelId: string,
): { comment: MappedComment } | { skip: SkipReason } {
  const c = thread.snippet.topLevelComment;
  const s = c.snippet;
  // The brand replying on its own video is not something to answer.
  if (s.authorChannelId?.value && s.authorChannelId.value === videoChannelId) return { skip: "own_channel" };
  const text = s.textOriginal.trim();
  if (!text) return { skip: "empty" };
  if (text.length > MAX_COMMENT_CHARS) return { skip: "too_long" };
  return {
    comment: {
      externalId: c.id,
      authorName: s.authorDisplayName.trim().slice(0, 100) || "(unknown)",
      text,
      publishedAt: new Date(s.publishedAt),
    },
  };
}
