import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { PLATFORMS } from "./constants";

const postSchema = new Schema(
  {
    brandId: { type: Schema.Types.ObjectId, ref: "Brand", required: true },
    platform: { type: String, enum: PLATFORMS, required: true },
    externalId: { type: String, required: true },
    title: { type: String, required: true },
    url: { type: String, required: true },
  },
  { timestamps: true },
);

// Re-importing the same video or post must not create a duplicate.
postSchema.index({ platform: 1, externalId: 1 }, { unique: true });

export type PostDoc = InferSchemaType<typeof postSchema>;
export const Post: Model<PostDoc> = models.Post ?? model("Post", postSchema);
