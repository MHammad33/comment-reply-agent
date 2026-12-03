import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { REPLY_STATUSES } from "./constants";

const replySchema = new Schema(
  {
    commentId: { type: Schema.Types.ObjectId, ref: "Comment", required: true },
    draftText: { type: String, required: true },
    // What the human approved or edited. Null until reviewed.
    finalText: { type: String, default: null },
    status: { type: String, enum: REPLY_STATUSES, default: "draft", required: true },
    model: { type: String, required: true },
    latencyMs: { type: Number, required: true },
  },
  { timestamps: true },
);

replySchema.index({ commentId: 1 });

export type ReplyDoc = InferSchemaType<typeof replySchema>;
export const Reply: Model<ReplyDoc> = models.Reply ?? model("Reply", replySchema);
