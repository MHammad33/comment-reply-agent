import { describe, expect, it } from "vitest";
import { pickSource } from "./source";

describe("inbox source", () => {
  it("opens on YouTube once a channel is connected, else the sandbox", () => {
    expect(pickSource(undefined, true)).toBe("youtube");
    expect(pickSource(undefined, false)).toBe("sandbox");
  });

  it("follows ?source= and ignores anything else", () => {
    expect(pickSource("sandbox", true)).toBe("sandbox");
    expect(pickSource("youtube", false)).toBe("youtube");
    expect(pickSource("instagram", true)).toBe("youtube");
    expect(pickSource(["sandbox"], false)).toBe("sandbox");
  });
});
