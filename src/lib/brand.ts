import { z } from "zod";
import { connectDb } from "@/lib/db";
import { notFound } from "@/lib/errors";
import { Brand } from "@/models";

export type BrandSettings = {
  id: string;
  name: string;
  voice: string;
  facts: string;
  signOff: string;
  productUrl: string;
};

export const brandUpdateSchema = z.object({
  voice: z.string().trim().min(10).max(2000),
  // Empty is allowed: the model then confirms nothing and says the team will check.
  facts: z.string().trim().max(3000),
  signOff: z.string().trim().max(100),
  // Where tracked links redirect. Only http(s), so a link can never become javascript: or similar.
  productUrl: z
    .string()
    .trim()
    .max(500)
    .refine((v) => v === "" || isHttpUrl(v), "must be an absolute http or https URL"),
});

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

// One brand in this project. A multi-brand version would take a brand id.
export async function getBrand(): Promise<BrandSettings> {
  await connectDb();
  const brand = await Brand.findOne().sort({ createdAt: 1 }).lean();
  if (!brand) throw notFound("No brand found. Run npm run seed.");
  return {
    id: String(brand._id),
    name: brand.name,
    voice: brand.voice,
    facts: brand.facts ?? "",
    signOff: brand.signOff ?? "",
    productUrl: brand.productUrl ?? "",
  };
}

// The brand's display name for page text. Never throws, so a page can still render.
export async function getBrandName(): Promise<string> {
  try {
    return (await getBrand()).name;
  } catch {
    return "the brand";
  }
}

export async function updateBrand(input: z.infer<typeof brandUpdateSchema>): Promise<BrandSettings> {
  const current = await getBrand();
  await Brand.updateOne({ _id: current.id }, input);
  return { ...current, ...input };
}
