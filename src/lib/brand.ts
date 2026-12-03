import { z } from "zod";
import { connectDb } from "@/lib/db";
import { notFound } from "@/lib/errors";
import { Brand } from "@/models";

export type BrandSettings = {
  id: string;
  name: string;
  voice: string;
  signOff: string;
  productUrl: string;
};

export const brandUpdateSchema = z.object({
  voice: z.string().trim().min(10).max(2000),
  signOff: z.string().trim().max(100),
});

// One brand in this project. A multi-brand version would take a brand id.
export async function getBrand(): Promise<BrandSettings> {
  await connectDb();
  const brand = await Brand.findOne().sort({ createdAt: 1 }).lean();
  if (!brand) throw notFound("No brand found. Run npm run seed.");
  return {
    id: String(brand._id),
    name: brand.name,
    voice: brand.voice,
    signOff: brand.signOff ?? "",
    productUrl: brand.productUrl ?? "",
  };
}

export async function updateBrand(input: z.infer<typeof brandUpdateSchema>): Promise<BrandSettings> {
  const current = await getBrand();
  await Brand.updateOne({ _id: current.id }, input);
  return { ...current, ...input };
}
