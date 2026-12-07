import type { Platform } from "@/models";
import { getYouTubeConnection } from "@/lib/youtube/connection";
import { createYouTubeAdapter } from "./youtube";

// What an adapter needs to post one reply.
export type PostTarget = {
  replyId: string;
  postId: string;
  // The platform's ids for the post (YouTube video id) and its owner channel.
  postExternalId: string;
  postChannelId: string | null;
  commentId: string;
  // The platform's own id for the comment being answered.
  commentExternalId: string;
  // The comment text the reply was approved for, to catch an edit before posting.
  commentText: string;
  text: string;
};

export type Posted = { platformReplyId: string; url: string | null };

// One per platform. Throws a PostingError when it knows the reply did not
// post (quota, login, comment gone). Any other throw counts as "may have posted".
export interface PostingAdapter {
  // Shown to the reviewer: "Check YouTube, then Retry posting."
  name: string;
  // Why this reply must not be posted (for example a video on someone else's
  // channel), or null. Checked before every attempt.
  cannotPost?(target: PostTarget): string | null;
  postReply(target: PostTarget): Promise<Posted>;
}

// The sandbox: our own seeded posts. Nothing external. The sandbox page shows
// posted replies straight from the database.
export const sandboxAdapter: PostingAdapter = {
  name: "the sandbox",
  async postReply(target) {
    return { platformReplyId: `sandbox-${target.replyId}`, url: `/sandbox/${target.postId}#c-${target.commentId}` };
  },
};

export type Adapters = Partial<Record<Platform, PostingAdapter>>;

// YouTube only when the owner has connected it (Connect YouTube in Settings,
// or the env vars from npm run youtube:connect). Without it, YouTube replies
// are "not connected" (see queue.ts).
let youtube: { key: string; adapter: PostingAdapter } | null = null;

export async function defaultAdapters(): Promise<Adapters> {
  const conn = await getYouTubeConnection();
  if (!conn) return { fake: sandboxAdapter };
  // One adapter per connection, so its access token is cached across runs.
  // In memory only; never logged.
  const key = `${conn.clientId}|${conn.channelId}|${conn.refreshToken}`;
  if (youtube?.key !== key) youtube = { key, adapter: createYouTubeAdapter(conn) };
  return { fake: sandboxAdapter, youtube: youtube.adapter };
}
