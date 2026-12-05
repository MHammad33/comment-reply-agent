import type { Label } from "@/models";

// How a label reads on screen. The ids stay as they are in the database and
// the prompt; people see plain words.
export type LabelTone = "emerald" | "rose" | "sky" | "zinc" | "outline";

export const LABEL_DISPLAY: Record<Label, { name: string; tone: LabelTone }> = {
  wants_to_buy: { name: "Buyer", tone: "emerald" },
  complaint: { name: "Complaint", tone: "rose" },
  question: { name: "Question", tone: "sky" },
  other: { name: "Other", tone: "zinc" },
  spam: { name: "Spam", tone: "outline" },
};

export function labelName(label: Label): string {
  return LABEL_DISPLAY[label].name;
}
