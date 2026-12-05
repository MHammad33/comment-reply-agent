import { RISK_FLAGS, type RiskFlag } from "@/models/constants";

// Topics where a wrong draft costs money or trust. The reviewer sees
// "Check: refund, shipping" on the card. Plain rules on the draft text, so a
// flag says "this draft talks about X", not "this draft is wrong".
// Approving a flagged draft is still allowed.
const A = "['’]"; // models write both straight and curly apostrophes
const RULES: Record<RiskFlag, RegExp> = {
  // Refunds, money back, and replacements (the prompt forbids offering either unless the facts say so).
  refund: /\b(refund\w*|money back|reimburs\w*|replace(d|s|ment|ments)?|exchange\w*|store credit|price adjustments?|difference back)\b/i,
  discount: /(\b(discount\w*|coupon\w*|promo\w*|voucher\w*|sale|loyalty points?)\b|\d+\s?% off)/i,
  price: /([$€£]\s?\d|\b\d+(\.\d+)?\s?(usd|eur|gbp|dollars?|euros?|pounds)\b|\b(price[sd]?|pricing|costs?|priced|free of charge)\b)/i,
  shipping: /\b(ship(s|ped|ping)?|deliver(s|y|ies|ed)?|dispatch\w*|courier|tracking number|postage)\b/i,
  availability: /\b(in stock|out of stock|back in stock|sold out|restock\w*|pre-?orders?|available|availability)\b/i,
  // Someone has to keep these: a follow-up, a check, something sent.
  promise: new RegExp(
    `\\b((we|i)(${A}ll| will) (get back|follow up|send|reach out|contact|confirm|check|let you know|look into|make (it|this|things) right|fix)` +
      `|(team|someone) will (get back|follow up|send|reach out|contact|confirm|check|let you know|look into)` +
      // Also the softer forms Groq writes: "let me check", "let's look into", "get back to you".
      `|(let me|let us|let${A}s) (check|look into|find out|get (this|it) fixed)` +
      `|get back to you|see what we can do|get (this|it) fixed` +
      `|guarantee\\w*|promise\\w*)\\b`,
    "i",
  ),
};

// Flags in a fixed order, so the card always reads the same way.
export function riskFlags(text: string | null): RiskFlag[] {
  if (!text) return [];
  return RISK_FLAGS.filter((flag) => RULES[flag].test(text));
}
