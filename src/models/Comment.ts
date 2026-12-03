import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { COMMENT_STATUSES, LABELS, PLATFORMS } from "./constants";

const commentSchema = new Schema(
  {
    postId: { type: Schema.Types.ObjectId, ref: "Post", required: true },
    platform: { type: String, enum: PLATFORMS, required: true },
    externalId: { type: String, required: true },
    authorName: { type: String, required: true },
    text: { type: String, required: true },
    status: { type: String, enum: COMMENT_STATUSES, default: "new", required: true },
    // Set by the AI on Day 2. Lives on the comment because every list view reads it.
    label: { type: String, enum: [...LABELS, null], default: null },
    publishedAt: { type: Date, required: true },
    // Last drafting failure, cleared on success. Lets a re-run retry only failures.
    lastError: { type: String, default: null },
    attempts: { type: Number, default: 0 },
  },
  { timestamps: true },
);

commentSchema.index({ platform: 1, externalId: 1 }, { unique: true });
commentSchema.index({ postId: 1, publishedAt: -1 });
// The live feed polls for comments changed after a cursor.
commentSchema.index({ updatedAt: 1 });

export type CommentDoc = InferSchemaType<typeof commentSchema>;
export const Comment: Model<CommentDoc> = models.Comment ?? model("Comment", commentSchema);
