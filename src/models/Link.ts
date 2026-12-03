import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { LABELS } from "./constants";

const linkSchema = new Schema(
  {
    slug: { type: String, required: true },
    targetUrl: { type: String, required: true },
    replyId: { type: Schema.Types.ObjectId, ref: "Reply", required: true },
    commentId: { type: Schema.Types.ObjectId, ref: "Comment", required: true },
    postId: { type: Schema.Types.ObjectId, ref: "Post", required: true },
    label: { type: String, enum: LABELS, required: true },
  },
  { timestamps: true },
);

linkSchema.index({ slug: 1 }, { unique: true });
// At most one tracked link per reply.
linkSchema.index({ replyId: 1 }, { unique: true });

export type LinkDoc = InferSchemaType<typeof linkSchema>;
export const Link: Model<LinkDoc> = models.Link ?? model("Link", linkSchema);
