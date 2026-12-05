import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { KEY_SOURCES, POST_STATES, PROVIDER_IDS, REPLY_STATUSES, RISK_FLAGS } from "./constants";

// Posting an approved reply to the platform (src/lib/posting/queue.ts).
// Same shape as the drafting queue: due time, lease, attempts.
const postSchema = new Schema(
  {
    state: { type: String, enum: POST_STATES, required: true },
    attempts: { type: Number, default: 0 },
    // When the queue may try again. Only "pending" replies are tried.
    nextAt: { type: Date, default: null },
    // A worker holds the reply until then, so nobody posts it twice.
    leaseUntil: { type: Date, default: null },
    // Plain message for the reviewer: why it is waiting, failed or not postable.
    error: { type: String, default: null },
    platformReplyId: { type: String, default: null },
    url: { type: String, default: null },
    // When it was posted.
    at: { type: Date, default: null },
  },
  { _id: false },
);

// One reply per comment. Regenerating overwrites the draft.
const replySchema = new Schema(
  {
    commentId: { type: Schema.Types.ObjectId, ref: "Comment", required: true },
    // Null when the model suggests not replying (spam).
    draftText: { type: String, default: null },
    // Why the model picked this label. Shown to the reviewer.
    reason: { type: String, default: "" },
    // Topics the draft touches that a reviewer should check (refund, shipping, ...).
    // Worked out from the draft text when it is drafted. Older replies have none.
    flags: { type: [String], enum: RISK_FLAGS, default: [] },
    // What the human approved or edited. Null until reviewed.
    finalText: { type: String, default: null },
    status: { type: String, enum: REPLY_STATUSES, default: "draft", required: true },
    // When a person approved, edited or rejected it (the Report's window).
    // Replies decided before Day 6 have none; the Report falls back to updatedAt.
    decidedAt: { type: Date, default: null },
    provider: { type: String, enum: PROVIDER_IDS, required: true },
    model: { type: String, required: true },
    // Whose key paid for the call. Never the key itself.
    keySource: { type: String, enum: KEY_SOURCES, required: true },
    latencyMs: { type: Number, required: true },
    inputTokens: { type: Number, default: null },
    outputTokens: { type: Number, default: null },
    // Null until approved. Replies approved before Day 6 have none and are never posted.
    post: { type: postSchema, default: null },
  },
  { timestamps: true },
);

replySchema.index({ commentId: 1 }, { unique: true });
// The posting queue claims the oldest due pending reply.
replySchema.index({ "post.state": 1, "post.nextAt": 1 });

export type ReplyDoc = InferSchemaType<typeof replySchema>;
export const Reply: Model<ReplyDoc> = models.Reply ?? model("Reply", replySchema);
