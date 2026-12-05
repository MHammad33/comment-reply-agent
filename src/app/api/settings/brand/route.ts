import { handle, readJson } from "@/lib/http";
import { brandUpdateSchema, updateBrand } from "@/lib/brand";

// Changing the voice or facts does not touch existing drafts. Regenerate to apply it.
export async function PUT(req: Request) {
  return handle(async () => updateBrand(await readJson(req, brandUpdateSchema)));
}
