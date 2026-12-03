import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { LABELS } from "./constants";

// postId and label are copied from the link so the dashboard can group
// clicks with one aggregation and no $lookup. No IP address is stored.
const clickSchema = new Schema(
  {
    linkId: { type: Schema.Types.ObjectId, ref: "Link", required: true },
    postId: { type: Schema.Types.ObjectId, ref: "Post", required: true },
    label: { type: String, enum: LABELS, required: true },
    userAgent: { type: String, default: null },
    // Link preview bots (Slack, Facebook...). Stored, but not counted as clicks.
    isBot: { type: Boolean, default: false, required: true },
  },
  { timestamps: true },
);

clickSchema.index({ postId: 1 });
clickSchema.index({ label: 1 });
clickSchema.index({ linkId: 1 });

export type ClickDoc = InferSchemaType<typeof clickSchema>;
export const Click: Model<ClickDoc> = models.Click ?? model("Click", clickSchema);
