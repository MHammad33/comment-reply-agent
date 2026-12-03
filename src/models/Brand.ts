import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";

const brandSchema = new Schema(
  {
    name: { type: String, required: true },
    // Free text the LLM follows: tone, length, do and don't.
    voice: { type: String, required: true },
    signOff: { type: String, default: "" },
    // Where wants_to_buy replies point. Used by tracked links on Day 3.
    productUrl: { type: String, default: "" },
  },
  { timestamps: true },
);

brandSchema.index({ name: 1 }, { unique: true });

export type BrandDoc = InferSchemaType<typeof brandSchema>;
export const Brand: Model<BrandDoc> = models.Brand ?? model("Brand", brandSchema);
