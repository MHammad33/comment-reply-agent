import { describe, expect, it } from "vitest";
import { thinDraft } from "./thin";

const SIGN = "- Brewline team";

describe("thinDraft", () => {
  it.each([
    ["{{link}} - Brewline team", "link_only"],
    ["{{link}} – Brewline team.", "link_only"],
    ["Here: {{link}} - Brewline team", "link_only"],
    ["https://brewline.example/s2 - Brewline team", "link_only"],
    ["- Brewline team", "no_message"],
  ] as const)("%j is %s", (text, kind) => {
    expect(thinDraft(text, SIGN)).toBe(kind);
  });

  it.each([
    "You can get the S2 right here: {{link}} - Brewline team",
    "Thank you! - Brewline team",
    "Thanks! - Brewline team",
    "Grab it here {{link}} - Brewline team",
    "Glad you liked it!",
  ])("%j is fine", (text) => {
    expect(thinDraft(text, SIGN)).toBeNull();
  });

  it("leaves a missing draft to its own message", () => {
    expect(thinDraft(null, SIGN)).toBeNull();
    expect(thinDraft("", SIGN)).toBeNull();
  });

  it("works with no sign-off set", () => {
    expect(thinDraft("{{link}}", "")).toBe("link_only");
    expect(thinDraft("See it here {{link}}", "")).toBeNull();
  });
});
