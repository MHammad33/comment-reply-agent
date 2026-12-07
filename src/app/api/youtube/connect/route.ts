import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { isOwnerRequest } from "@/lib/http";
import { authUrl, oauthClientFromEnv, pkcePair } from "@/lib/youtube/oauth";
import { FLOW_COOKIE, FLOW_MAX_AGE_S, CALLBACK_PATH, redirectUri, sealFlow, settingsUrl } from "@/lib/youtube/flow";

// Connect YouTube: sends the owner to Google's consent page. Owner only, so a
// visitor can never put their channel into this demo.
export async function GET(req: Request) {
  if (!(await isOwnerRequest())) return NextResponse.redirect(settingsUrl(req, "owner_only"));
  const client = oauthClientFromEnv();
  if (!client) return NextResponse.redirect(settingsUrl(req, "not_configured"));

  const state = randomBytes(16).toString("base64url");
  const { verifier, challenge } = pkcePair();
  const res = NextResponse.redirect(authUrl(client, redirectUri(), state, challenge));
  res.cookies.set(FLOW_COOKIE, sealFlow({ state, verifier, at: Date.now() }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    // Lax: the cookie must come back on Google's top-level redirect to us.
    sameSite: "lax",
    path: CALLBACK_PATH,
    maxAge: FLOW_MAX_AGE_S,
  });
  return res;
}
