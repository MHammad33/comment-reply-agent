import { cookies } from "next/headers";
import { handle, readJson, readVisitorSettings } from "@/lib/http";
import {
  VISITOR_COOKIE,
  describeVisitorSettings,
  sealVisitorSettings,
  visitorSettingsSchema,
} from "@/lib/ai/config";

const COOKIE_OPTIONS = {
  httpOnly: true, // page scripts cannot read it
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: 60 * 60 * 24 * 30,
};

// Save the visitor's provider, model and (optional) key in an encrypted cookie.
// Leaving the key empty keeps the key already saved for the same provider.
export async function PUT(req: Request) {
  return handle(async () => {
    const input = await readJson(req, visitorSettingsSchema);
    const previous = await readVisitorSettings();
    const keepKey = !input.apiKey && previous?.provider === input.provider ? previous.apiKey : undefined;
    const settings = {
      provider: input.provider,
      model: input.model || undefined,
      apiKey: input.provider === "fake" ? undefined : input.apiKey || keepKey,
    };
    (await cookies()).set(VISITOR_COOKIE, sealVisitorSettings(settings), COOKIE_OPTIONS);
    return describeVisitorSettings(settings);
  });
}

// Forget the visitor's settings and key. Falls back to the server defaults.
export async function DELETE() {
  return handle(async () => {
    (await cookies()).delete(VISITOR_COOKIE);
    return describeVisitorSettings(null);
  });
}
