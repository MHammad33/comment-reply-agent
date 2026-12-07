import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";

// The owner's connected YouTube channel, saved by Connect YouTube in Settings.
// One document, _id "youtube". The refresh token is encrypted with
// KEY_ENCRYPTION_SECRET (src/lib/crypto.ts) and never leaves the server.
const channelConnectionSchema = new Schema(
  {
    _id: { type: String, required: true },
    channelId: { type: String, required: true },
    channelTitle: { type: String, required: true },
    refreshTokenEnc: { type: String, required: true },
    connectedAt: { type: Date, required: true },
    // Last whole-channel import attempt (src/lib/jobs/tick.ts), and how it went.
    lastImportAt: { type: Date, default: null },
    lastImportInserted: { type: Number, default: 0 },
    lastImportError: { type: String, default: null },
  },
  { timestamps: true },
);

export type ChannelConnectionDoc = InferSchemaType<typeof channelConnectionSchema>;
export const ChannelConnection: Model<ChannelConnectionDoc> =
  models.ChannelConnection ?? model("ChannelConnection", channelConnectionSchema);
