import type { YouTubeThread } from "./client";

// Test helper: one comment thread shaped like the YouTube API response.
export function thread(
  id: string,
  text: string,
  opts: { author?: string; channel?: string; publishedAt?: string } = {},
): YouTubeThread {
  return {
    id,
    snippet: {
      videoId: "dQw4w9WgXcQ",
      channelId: "UC_owner",
      totalReplyCount: 0,
      topLevelComment: {
        id,
        snippet: {
          authorDisplayName: opts.author ?? "viewer",
          authorChannelId: { value: opts.channel ?? `UC_${id}` },
          textOriginal: text,
          publishedAt: opts.publishedAt ?? "2026-12-01T10:00:00Z",
          likeCount: 0,
        },
      },
    },
  };
}
