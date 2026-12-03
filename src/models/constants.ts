export const PLATFORMS = ["fake", "youtube"] as const;
export type Platform = (typeof PLATFORMS)[number];

export const LABELS = ["question", "complaint", "wants_to_buy", "spam"] as const;
export type Label = (typeof LABELS)[number];

export const COMMENT_STATUSES = ["new", "drafted", "approved", "rejected"] as const;
export type CommentStatus = (typeof COMMENT_STATUSES)[number];

export const REPLY_STATUSES = ["draft", "approved", "edited", "rejected"] as const;
export type ReplyStatus = (typeof REPLY_STATUSES)[number];
