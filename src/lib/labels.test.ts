import { describe, expect, it } from "vitest";
import { LABELS } from "@/models";
import { LABEL_DISPLAY, labelName } from "./labels";

describe("label display names", () => {
  it("shows plain words, never the stored id", () => {
    expect(LABELS.map(labelName)).toEqual(["Question", "Complaint", "Buyer", "Other", "Spam"]);
    for (const l of LABELS) expect(labelName(l)).not.toContain("_");
  });

  it("gives every label a distinct name", () => {
    const names = Object.values(LABEL_DISPLAY).map((d) => d.name);
    expect(new Set(names).size).toBe(LABELS.length);
  });
});
