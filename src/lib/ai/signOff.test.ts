import { describe, expect, it } from "vitest";
import { withSignOff } from "./signOff";

const SIGN = "- Brewline team";

describe("withSignOff", () => {
  it.each([
    ["missing", "Glad you liked it!", "Glad you liked it! - Brewline team"],
    ["exact", "Glad you liked it! - Brewline team", "Glad you liked it! - Brewline team"],
    ["en dash", "Glad you liked it! – Brewline team", "Glad you liked it! - Brewline team"],
    ["em dash, no space", "Glad you liked it! —Brewline team", "Glad you liked it! - Brewline team"],
    ["different case", "Glad you liked it! - BREWLINE Team", "Glad you liked it! - Brewline team"],
    ["trailing spaces and period", "Glad you liked it! - Brewline team.  ", "Glad you liked it! - Brewline team"],
    ["on its own line", "Glad you liked it!\n\n- Brewline team", "Glad you liked it! - Brewline team"],
    ["written twice", "Glad you liked it! - Brewline team - Brewline team", "Glad you liked it! - Brewline team"],
  ])("%s", (_, reply, expected) => {
    expect(withSignOff(reply, SIGN)).toBe(expected);
  });

  it("keeps the brand name when it is part of the sentence", () => {
    expect(withSignOff("Brewline team loves this one!", SIGN)).toBe("Brewline team loves this one! - Brewline team");
  });

  it("changes nothing when the sign-off is empty", () => {
    expect(withSignOff("Thanks! ", "")).toBe("Thanks! ");
    expect(withSignOff("Thanks!", "   ")).toBe("Thanks!");
  });

  it("keeps null (spam) as null", () => {
    expect(withSignOff(null, SIGN)).toBeNull();
  });

  it("treats sign-off characters as text, not a pattern", () => {
    expect(withSignOff("See you (soon)", "(B+)")).toBe("See you (soon) (B+)");
    expect(withSignOff("See you (b+)", "(B+)")).toBe("See you (B+)");
  });
});
