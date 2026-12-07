import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { isOwnerRequest } from "@/lib/http";
import { errInfo, logger } from "@/lib/log";
import { saveYouTubeConnection } from "@/lib/youtube/connection";
import { YOUTUBE_SCOPE, exchangeCode, myChannel, oauthClientFromEnv } from "@/lib/youtube/oauth";
import { CALLBACK_PATH, FLOW_COOKIE, openFlow, redirectUri, settingsUrl, type ConnectResult } from "@/lib/youtube/flow";

// Google sends the owner back here with a one-time code. We check state,
// trade the code (with the PKCE verifier) for a refresh token, read which
// channel it is, and save it encrypted. The token is never logged or shown.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const store = await cookies();
  const flow = openFlow(store.get(FLOW_COOKIE)?.value);

  const done = (result: ConnectResult) => {
    const res = NextResponse.redirect(settingsUrl(req, result));
    res.cookies.set(FLOW_COOKIE, "", { path: CALLBACK_PATH, maxAge: 0 });
    return res;
  };

  if (!(await isOwnerRequest())) return done("owner_only");
  const client = oauthClientFromEnv();
  if (!client) return done("not_configured");
  if (url.searchParams.get("error")) return done("denied");

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!flow || !code || !state || state !== flow.state) return done("expired");

  let result: ConnectResult;
  try {
    const tokens = await exchangeCode(client, code, redirectUri(), flow.verifier);
    if (!tokens.scope.split(" ").includes(YOUTUBE_SCOPE)) {
      result = "scope";
    } else {
      const channel = await myChannel(tokens.accessToken);
      await saveYouTubeConnection({ channelId: channel.id, channelTitle: channel.title, refreshToken: tokens.refreshToken });
      result = "connected";
    }
  } catch (err) {
    logger.warn({ event: "youtube.connect_failed", err: errInfo(err) }, "Connect YouTube failed");
    result = "error";
  }
  return done(result);
}
