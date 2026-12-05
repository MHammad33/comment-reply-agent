import { describe, expect, it, vi } from "vitest";
import {
  OAuthError,
  YOUTUBE_SCOPE,
  accessTokenSource,
  authUrl,
  exchangeCode,
  myChannel,
  pkcePair,
  upsertEnv,
  youtubeConnectionFromEnv,
} from "./oauth";
import { createHash } from "node:crypto";

const CLIENT = { clientId: "cid.apps.googleusercontent.com", clientSecret: "csecret" };
const CONN = { ...CLIENT, refreshToken: "1//refresh-SECRET", channelId: "UC_owner" };

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("env", () => {
  it("is connected only with all four values", () => {
    const env = { GOOGLE_OAUTH_CLIENT_ID: "a", GOOGLE_OAUTH_CLIENT_SECRET: "b", YOUTUBE_REFRESH_TOKEN: "c", YOUTUBE_CHANNEL_ID: "d" };
    expect(youtubeConnectionFromEnv(env)).toEqual({ clientId: "a", clientSecret: "b", refreshToken: "c", channelId: "d" });
    for (const k of Object.keys(env)) expect(youtubeConnectionFromEnv({ ...env, [k]: " " })).toBeNull();
  });
});

describe("authUrl", () => {
  it("asks for the YouTube scope offline, with PKCE and state", () => {
    const { verifier, challenge } = pkcePair();
    expect(challenge).toBe(createHash("sha256").update(verifier).digest("base64url"));
    const u = new URL(authUrl(CLIENT, "http://127.0.0.1:5555/callback", "st", challenge));
    expect(u.origin + u.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(u.searchParams)).toMatchObject({
      client_id: CLIENT.clientId,
      redirect_uri: "http://127.0.0.1:5555/callback",
      response_type: "code",
      scope: YOUTUBE_SCOPE,
      access_type: "offline",
      prompt: "consent",
      state: "st",
      code_challenge: challenge,
      code_challenge_method: "S256",
    });
    expect(u.toString()).not.toContain(CLIENT.clientSecret);
  });
});

describe("exchangeCode", () => {
  it("sends the code with the verifier and returns the refresh token", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      json(200, { access_token: "at", expires_in: 3599, refresh_token: "rt", scope: YOUTUBE_SCOPE }),
    );
    const r = await exchangeCode(CLIENT, "code1", "http://127.0.0.1:1/callback", "ver", fetchImpl);
    expect(r).toEqual({ refreshToken: "rt", accessToken: "at", scope: YOUTUBE_SCOPE });
    const body = new URLSearchParams(String(fetchImpl.mock.calls[0][1]!.body));
    expect(Object.fromEntries(body)).toMatchObject({ grant_type: "authorization_code", code: "code1", code_verifier: "ver" });
  });

  it("fails clearly when Google sends no refresh token", async () => {
    const fetchImpl = async () => json(200, { access_token: "at", expires_in: 3599 });
    await expect(exchangeCode(CLIENT, "c", "r", "v", fetchImpl as typeof fetch)).rejects.toMatchObject({ code: "no_refresh_token" });
  });
});

describe("accessTokenSource", () => {
  it("caches the token until a minute before it expires, and shares one refresh", async () => {
    let t = 0;
    let n = 0;
    const fetchImpl = vi.fn(async () => json(200, { access_token: `at${++n}`, expires_in: 3600 }));
    const src = accessTokenSource(CONN, fetchImpl as unknown as typeof fetch, () => t);

    expect(await Promise.all([src.get(), src.get(), src.get()])).toEqual(["at1", "at1", "at1"]);
    t = 3530_000;
    expect(await src.get()).toBe("at1");
    t = 3541_000;
    expect(await src.get()).toBe("at2");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("reports invalid_grant without ever including the refresh token", async () => {
    const fetchImpl = async () => json(400, { error: "invalid_grant", error_description: "Token has been expired or revoked." });
    const err = await accessTokenSource(CONN, fetchImpl as typeof fetch).get().catch((e) => e);
    expect(err).toBeInstanceOf(OAuthError);
    expect(err).toMatchObject({ code: "invalid_grant", status: 400 });
    expect(String(err.message)).not.toContain("SECRET");
  });

  it("tries again after a failed refresh", async () => {
    const responses = [json(500, {}), json(200, { access_token: "ok", expires_in: 3600 })];
    const src = accessTokenSource(CONN, (async () => responses.shift()!) as typeof fetch);
    await expect(src.get()).rejects.toMatchObject({ code: "http500" });
    expect(await src.get()).toBe("ok");
  });
});

describe("myChannel", () => {
  it("returns the logged-in channel, or says there is none", async () => {
    const ok = async () => json(200, { items: [{ id: "UC1", snippet: { title: "Brewline" } }] });
    expect(await myChannel("at", ok as typeof fetch)).toEqual({ id: "UC1", title: "Brewline" });
    const none = async () => json(200, {});
    await expect(myChannel("at", none as typeof fetch)).rejects.toMatchObject({ code: "no_channel" });
  });
});

describe("upsertEnv", () => {
  it("replaces existing keys in place, appends new ones, keeps the rest", () => {
    const before = "# comment\nMONGODB_URI=mongodb://x\nYOUTUBE_REFRESH_TOKEN=old\n";
    expect(upsertEnv(before, { YOUTUBE_REFRESH_TOKEN: "1//new", YOUTUBE_CHANNEL_ID: "UC1" })).toBe(
      "# comment\nMONGODB_URI=mongodb://x\nYOUTUBE_REFRESH_TOKEN=1//new\nYOUTUBE_CHANNEL_ID=UC1\n",
    );
  });

  it("keeps Windows line endings, and works on an empty file", () => {
    expect(upsertEnv("A=1\r\n", { B: "2" })).toBe("A=1\r\nB=2\r\n");
    expect(upsertEnv("", { B: "2" })).toBe("B=2\n");
  });

  it("does not touch a key that only starts the same", () => {
    expect(upsertEnv("YOUTUBE_CHANNEL_ID_OLD=x\n", { YOUTUBE_CHANNEL_ID: "UC1" })).toBe("YOUTUBE_CHANNEL_ID_OLD=x\nYOUTUBE_CHANNEL_ID=UC1\n");
  });

  it("refuses values that would break the file", () => {
    expect(() => upsertEnv("", { A: "two words" })).toThrow();
    expect(() => upsertEnv("", { A: "x\nEVIL=1" })).toThrow();
  });
});
