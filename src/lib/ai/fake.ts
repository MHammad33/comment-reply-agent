import type { Label } from "@/models/constants";
import type { TriageInput } from "./prompt";
import { LINK_PLACEHOLDER, type Triage } from "./schema";
import { providerFailure, type ProviderError } from "./errors";
import { dailyCap, dailyCapReached } from "./usageCap";

// Deterministic stand-in for a real model. Keyword rules, no network.
// Good enough to drive the UI and tests. Says nothing about real label quality.
const RULES: [Label, RegExp][] = [
  [
    "spam",
    /\b(dm me|followers|link in bio|bit\.ly|sub 4 sub|earn \$|guaranteed|trading bot|claim here|visit \w+ dot|you won)\b/i,
  ],
  [
    "complaint",
    /\b(not paying|hasn't shipped|no reply|sour|misleading|out of sync|tore|didn't work|frustrating|dull|difference back|has dropped|refund|never showed up|not great|too formal|seem broken|wrong page|twice)\b/i,
  ],
  [
    "wants_to_buy",
    /\b(take my money|where can i buy|bulk pricing|to my cart|i'll take|want to get this|still available|combo price|want the same one|where can i try|sign me up|get access|pricing for)\b/i,
  ],
  // Last, so "Love this. Is it still available?" stays a buyer.
  ["other", /\b(love this|loved|thanks for the video|great video|great channel|nicely done|so helpful|gorgeous|clean design)\b/i],
];

const REPLIES: Record<Exclude<Label, "spam">, string> = {
  question: "Thanks for asking! Our team will follow up with the details shortly.",
  complaint: "Sorry about this. Please DM us your order number and we will make it right.",
  wants_to_buy: `Great choice! You can get it here: ${LINK_PLACEHOLDER}`,
  other: "Thank you, glad you enjoyed it!",
};

// FAKE_LLM_FAIL makes every fake call fail, to try the retry paths without a
// real provider: "rate_limited", "rate_limited:90000" (wait in ms),
// "provider_down", "bad_key", "bad_output" or "daily_cap". Unset: no failures.
export function fakeFailure(setting = process.env.FAKE_LLM_FAIL): ProviderError | null {
  const spec = setting?.trim();
  if (!spec) return null;
  const [kind, msText] = spec.split(":");
  const ms = Number(msText);
  const retryAfterMs = Number.isFinite(ms) && ms > 0 ? ms : undefined;

  if (kind === "daily_cap") return dailyCapReached(dailyCap());
  if (kind === "rate_limited" || kind === "provider_down" || kind === "bad_key" || kind === "bad_output") {
    return providerFailure(kind, FAKE_NAME, retryAfterMs);
  }
  return null;
}

const FAKE_NAME = "The fake provider";

export function fakeTriage(input: TriageInput): Triage {
  const label = RULES.find(([, re]) => re.test(input.commentText))?.[0] ?? "question";
  if (label === "spam") {
    return { label, reason: "[fake] Matched a spam keyword rule.", reply: null };
  }
  // No sign-off here: processComment adds it for every provider.
  return {
    label,
    reason: `[fake] Matched a ${label} keyword rule.`,
    reply: `[fake] ${REPLIES[label]}`,
  };
}
