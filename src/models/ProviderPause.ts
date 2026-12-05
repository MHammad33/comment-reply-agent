import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";

// One shared "back off" per provider and key, e.g. _id "groq:server".
// Set after a rate limit. Every drafting worker in every process (server,
// scripts, several Cloud Run instances) checks it before calling the provider.
const providerPauseSchema = new Schema(
  {
    _id: { type: String, required: true },
    pausedUntil: { type: Date, required: true },
  },
  { timestamps: true },
);

export type ProviderPauseDoc = InferSchemaType<typeof providerPauseSchema>;
export const ProviderPause: Model<ProviderPauseDoc> =
  models.ProviderPause ?? model("ProviderPause", providerPauseSchema);
