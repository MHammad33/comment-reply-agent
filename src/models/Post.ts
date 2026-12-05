import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { PLATFORMS } from "./constants";

const postSchema = new Schema(
  {
    brandId: { type: Schema.Types.ObjectId, ref: "Brand", required: true },
    platform: { type: String, enum: PLATFORMS, required: true },
    externalId: { type: String, required: true },
    title: { type: String, required: true },
    url: { type: String, required: true },
    // The YouTube channel the video belongs to, saved on import. Replies are
    // posted only when it is the connected channel. Null on sandbox posts and
    // on videos imported before Day 6 (those are never posted to).
    channelId: { type: String, default: null },
    // Last automatic import attempt of a watched video (src/lib/jobs/tick.ts).
    // Stamped after failures too, so a quota error is not retried every minute.
    lastImportedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

// Re-importing the same video or post must not create a duplicate.
postSchema.index({ platform: 1, externalId: 1 }, { unique: true });

export type PostDoc = InferSchemaType<typeof postSchema>;
export const Post: Model<PostDoc> = models.Post ?? model("Post", postSchema);
