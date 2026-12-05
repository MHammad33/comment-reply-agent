export const PLATFORMS = ["fake", "youtube"] as const;
export type Platform = (typeof PLATFORMS)[number];

// other: praise, thanks and chat that need no information. Added on Day 5, so
// older comments never carry it.
export const LABELS = ["question", "complaint", "wants_to_buy", "other", "spam"] as const;
export type Label = (typeof LABELS)[number];

// Topics a draft touches that a reviewer should check (src/lib/ai/flags.ts).
export const RISK_FLAGS = ["refund", "discount", "price", "shipping", "availability", "promise"] as const;
export type RiskFlag = (typeof RISK_FLAGS)[number];

export const COMMENT_STATUSES = ["new", "drafted", "approved", "rejected"] as const;
export type CommentStatus = (typeof COMMENT_STATUSES)[number];

export const REPLY_STATUSES = ["draft", "approved", "edited", "rejected"] as const;
export type ReplyStatus = (typeof REPLY_STATUSES)[number];

export const PROVIDER_IDS = ["gemini", "groq", "openai", "fake"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

// "none" is the fake provider, which needs no key.
export const KEY_SOURCES = ["server", "visitor", "none"] as const;
export type KeySource = (typeof KEY_SOURCES)[number];

// Why the last drafting attempt failed. Decides whether the queue waits,
// backs off or stops (see src/lib/drafting/schedule.ts).
export const PROVIDER_ERROR_KINDS = ["rate_limited", "daily_cap", "provider_down", "bad_key", "bad_output"] as const;
export type ProviderErrorKind = (typeof PROVIDER_ERROR_KINDS)[number];

// Where an approved reply is on its way to the platform (src/lib/posting/).
export const POST_STATES = ["pending", "posting", "posted", "failed", "not_postable"] as const;
export type PostState = (typeof POST_STATES)[number];
