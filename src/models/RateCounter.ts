import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";

// Fixed-window request counts, e.g. _id "sandbox-comment:<hmac>:<window start>".
// Mongo's TTL monitor deletes a window once it has expired (within about a minute).
const rateCounterSchema = new Schema({
  _id: { type: String, required: true },
  count: { type: Number, required: true },
  expiresAt: { type: Date, required: true },
});

rateCounterSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type RateCounterDoc = InferSchemaType<typeof rateCounterSchema>;
export const RateCounter: Model<RateCounterDoc> = models.RateCounter ?? model("RateCounter", rateCounterSchema);
