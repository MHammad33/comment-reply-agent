import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";

// One document per UTC day. Counts LLM calls made with the server's own key,
// so a public demo cannot burn the free quota.
const usageCounterSchema = new Schema({
  day: { type: String, required: true }, // YYYY-MM-DD (UTC)
  serverKeyCalls: { type: Number, default: 0 },
});

usageCounterSchema.index({ day: 1 }, { unique: true });

export type UsageCounterDoc = InferSchemaType<typeof usageCounterSchema>;
export const UsageCounter: Model<UsageCounterDoc> =
  models.UsageCounter ?? model("UsageCounter", usageCounterSchema);
