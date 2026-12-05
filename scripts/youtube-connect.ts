import { config } from "dotenv";
config({ path: ".env.local", quiet: true });

import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { YOUTUBE_SCOPE, authUrl, exchangeCode, myChannel, oauthClientFromEnv, pkcePair, upsertEnv } from "../src/lib/youtube/oauth";

// Usage: npm run youtube:connect
// The channel owner logs in once. Writes YOUTUBE_REFRESH_TOKEN and
// YOUTUBE_CHANNEL_ID to .env.local. The token is never printed.
// Needs a Desktop OAuth client (GOOGLE_OAUTH_CLIENT_ID / _SECRET) with you
// added as a test user. In Testing mode Google expires the token after 7 days:
// run this again then.

const ENV_FILE = ".env.local";
const WAIT_MS = 5 * 60_000;

async function main() {
  const client = oauthClientFromEnv();
  if (!client) throw new Error("Set GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET in .env.local (a Desktop app OAuth client).");

  const state = randomBytes(16).toString("base64url");
  const { verifier, challenge } = pkcePair();

  // Loopback redirect on a free port, reachable only from this machine.
  const result = await new Promise<{ code: string; redirectUri: string }>((resolve, reject) => {
    let redirectUri = "";
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (url.pathname !== "/callback") {
        res.writeHead(404).end();
        return;
      }
      const finish = (status: number, text: string, err?: Error) => {
        res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" }).end(text);
        server.close();
        clearTimeout(timer);
        if (err) reject(err);
      };
      if (url.searchParams.get("state") !== state) return finish(400, "State mismatch. Run the command again.", new Error("State mismatch: the response did not come from this login."));
      const error = url.searchParams.get("error");
      if (error) return finish(400, `Google said: ${error}. You can close this tab.`, new Error(`Google refused the login: ${error}`));
      const code = url.searchParams.get("code");
      if (!code) return finish(400, "No code in the response.", new Error("No authorization code in the response."));
      finish(200, "Connected. You can close this tab and go back to the terminal.");
      resolve({ code, redirectUri });
    });
    const timer = setTimeout(() => {
      server.close();
      reject(new Error("Timed out after 5 minutes waiting for the login."));
    }, WAIT_MS);
    server.listen(0, "127.0.0.1", () => {
      redirectUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}/callback`;
      console.log("Open this link, log in with the Google account that owns the channel, and allow access:\n");
      console.log(authUrl(client, redirectUri, state, challenge));
      console.log("\nWaiting for the login (5 minutes)...");
    });
  });

  const tokens = await exchangeCode(client, result.code, result.redirectUri, verifier);
  if (!tokens.scope.split(" ").includes(YOUTUBE_SCOPE)) {
    throw new Error("The YouTube permission was not granted. Run again and tick the YouTube box on Google's screen.");
  }
  const channel = await myChannel(tokens.accessToken);

  const before = existsSync(ENV_FILE) ? readFileSync(ENV_FILE, "utf8") : "";
  writeFileSync(ENV_FILE, upsertEnv(before, { YOUTUBE_REFRESH_TOKEN: tokens.refreshToken, YOUTUBE_CHANNEL_ID: channel.id }));

  console.log(`\nConnected to the channel "${channel.title}".`);
  console.log(`Saved YOUTUBE_REFRESH_TOKEN and YOUTUBE_CHANNEL_ID to ${ENV_FILE}. Restart the dev server to use them.`);
  console.log("Replies are posted only on this channel's own videos.");
}

main().catch((err) => {
  console.error("Connect failed:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
