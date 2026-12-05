import type { Platform } from "@/models";

// What an adapter needs to post one reply.
export type PostTarget = {
  replyId: string;
  postId: string;
  commentId: string;
  // The platform's own id for the comment being answered.
  commentExternalId: string;
  text: string;
};

export type Posted = { platformReplyId: string; url: string | null };

// One per platform. Throws a PostingError when it knows the reply did not
// post (quota, login, comment gone). Any other throw counts as "may have posted".
export interface PostingAdapter {
  // Shown to the reviewer: "Check YouTube, then Retry posting."
  name: string;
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

// The YouTube adapter joins on Day 6 Task 6. Until then YouTube replies are
// not postable (see postability in queue.ts).
export function defaultAdapters(): Adapters {
  return { fake: sandboxAdapter };
}
