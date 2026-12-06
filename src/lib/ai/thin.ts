import { LINK_PLACEHOLDER } from "./schema";
import { withoutSignOff } from "./signOff";

// A draft that says nothing: once the link and the sign-off are taken out,
// fewer than 2 words are left ("{{link}} - Brewline team"), or none at all.
// A short reply with no link ("Thanks!") is fine. Approving it
// would post a bare link, so the card asks for an edit or a new draft.
// Worked out when the inbox loads, so drafts made before this check get it too.
export type ThinDraft = "link_only" | "no_message";

const URL_RE = /https?:\/\/\S+/gi;
const WORD_RE = /\p{L}[\p{L}\p{N}'’]*/gu;

export function thinDraft(text: string | null, signOff: string): ThinDraft | null {
  if (!text) return null; // "no reply suggested" has its own message
  const body = withoutSignOff(text, signOff);
  const hasLink = body.includes(LINK_PLACEHOLDER) || URL_RE.test(body);
  URL_RE.lastIndex = 0;
  const words = body.split(LINK_PLACEHOLDER).join(" ").replace(URL_RE, " ").match(WORD_RE) ?? [];
  if (hasLink && words.length < 2) return "link_only";
  return words.length === 0 ? "no_message" : null;
}

export const THIN_MESSAGE: Record<ThinDraft, string> = {
  link_only: "Only a link, no message. Edit it or draft again.",
  no_message: "Only the sign-off, no message. Edit it or draft again.",
};
