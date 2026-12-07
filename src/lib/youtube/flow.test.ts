import { describe, expect, it } from "vitest";
import { CONNECT_RESULTS, openFlow, redirectUri, sealFlow, settingsUrl } from "./flow";

describe("Connect YouTube flow cookie", () => {
  const flow = { state: "s1", verifier: "v1", at: 1_000_000 };

  it("round trips within 10 minutes", () => {
    expect(openFlow(sealFlow(flow), flow.at + 9 * 60_000)).toEqual(flow);
  });

  it("expires after 10 minutes", () => {
    expect(openFlow(sealFlow(flow), flow.at + 11 * 60_000)).toBeNull();
  });

  it("rejects missing and tampered cookies", () => {
    expect(openFlow(undefined)).toBeNull();
    const sealed = sealFlow(flow);
    expect(openFlow(sealed.slice(0, -2) + "xx", flow.at)).toBeNull();
  });

  it("builds the callback from APP_BASE_URL", () => {
    expect(redirectUri()).toBe("http://localhost:3000/api/youtube/callback");
  });

  it("sends the owner back to the YouTube card with a known result", () => {
    const url = settingsUrl(new Request("http://localhost:3001/api/youtube/callback?code=x"), "connected");
    expect(url.toString()).toBe("http://localhost:3001/settings?youtube=connected#youtube");
    expect(CONNECT_RESULTS.connected).toMatch(/connected/i);
  });
});
