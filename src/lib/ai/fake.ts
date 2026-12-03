import type { Label } from "@/models/constants";
import type { TriageInput } from "./prompt";
import { LINK_PLACEHOLDER, type Triage } from "./schema";

// Deterministic stand-in for a real model. Keyword rules, no network.
// Good enough to drive the UI and tests. Says nothing about real label quality.
const RULES: [Label, RegExp][] = [
  [
    "spam",
    /\b(dm me|followers|link in bio|bit\.ly|sub 4 sub|earn \$|guaranteed|trading bot|claim here|visit \w+ dot|you won)\b/i,
  ],
  [
    "complaint",
    /\b(not paying|hasn't shipped|no reply|sour|misleading|out of sync|tore|didn't work|frustrating|dull|difference back|has dropped|refund)\b/i,
  ],
  [
    "wants_to_buy",
    /\b(take my money|where can i buy|bulk pricing|to my cart|i'll take|want to get this|still available|combo price|want the same one)\b/i,
  ],
];

const REPLIES: Record<Exclude<Label, "spam">, string> = {
  question: "Thanks for asking! Our team will follow up with the details shortly.",
  complaint: "Sorry about this. Please DM us your order number and we will make it right.",
  wants_to_buy: `Great choice! You can get it here: ${LINK_PLACEHOLDER}`,
};

export function fakeTriage(input: TriageInput): Triage {
  const label = RULES.find(([, re]) => re.test(input.commentText))?.[0] ?? "question";
  if (label === "spam") {
    return { label, reason: "[fake] Matched a spam keyword rule.", reply: null };
  }
  const signOff = input.signOff ? ` ${input.signOff}` : "";
  return {
    label,
    reason: `[fake] Matched a ${label} keyword rule.`,
    reply: `[fake] ${REPLIES[label]}${signOff}`,
  };
}
