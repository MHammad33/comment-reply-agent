import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { KEY_SOURCES, PROVIDER_IDS, REPLY_STATUSES, RISK_FLAGS } from "./constants";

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
    provider: { type: String, enum: PROVIDER_IDS, required: true },
    model: { type: String, required: true },
    // Whose key paid for the call. Never the key itself.
    keySource: { type: String, enum: KEY_SOURCES, required: true },
    latencyMs: { type: Number, required: true },
    inputTokens: { type: Number, default: null },
    outputTokens: { type: Number, default: null },
  },
  { timestamps: true },
);

replySchema.index({ commentId: 1 }, { unique: true });

export type ReplyDoc = InferSchemaType<typeof replySchema>;
export const Reply: Model<ReplyDoc> = models.Reply ?? model("Reply", replySchema);
