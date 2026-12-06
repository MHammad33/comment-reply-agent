// The brand sign-off is added in code, not by the model: models sometimes
// drop it or rewrite it ("–" for "-"). A trailing copy the model added anyway
// is removed first, so the sign-off appears exactly once.

const DASHES = "-‐‑‒–—―−";
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Matches the sign-off at the end of a reply, ignoring dash type, spacing and
// case, plus trailing punctuation the model may put after it.
function trailingSignOff(signOff: string): RegExp {
  const pattern = [...signOff]
    .map((ch) => {
      if (/\s/.test(ch)) return "\\s*";
      if (DASHES.includes(ch)) return `[${DASHES}]`;
      return escapeRe(ch);
    })
    .join("");
  return new RegExp(`\\s*${pattern}[\\s.!]*$`, "iu");
}

export function withSignOff(reply: string, signOff: string): string;
export function withSignOff(reply: string | null, signOff: string): string | null;
export function withSignOff(reply: string | null, signOff: string): string | null {
  const sign = signOff.trim();
  if (reply === null || !sign) return reply;

  const re = trailingSignOff(sign);
  let body = reply.trimEnd();
  // A loop, because a model can repeat it.
  while (re.test(body)) body = body.replace(re, "").trimEnd();
  return body ? `${body} ${sign}` : sign;
}

// The reply without its sign-off (every trailing copy), for checks on what it says.
export function withoutSignOff(reply: string, signOff: string): string {
  const sign = signOff.trim();
  let body = reply.trimEnd();
  if (!sign) return body;
  const re = trailingSignOff(sign);
  while (re.test(body)) body = body.replace(re, "").trimEnd();
  return body;
}
