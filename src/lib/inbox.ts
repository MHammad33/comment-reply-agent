import type { CommentStatus, Label } from "@/models";

// The buyer-first inbox: what a community manager should answer first.
// Pure, so the order is unit-tested without a database or a browser.

export type InboxComment = {
  status: CommentStatus;
  label: Label | null;
  // When the comment reached the inbox. Waiting is counted from here, not
  // from publishedAt: imported YouTube comments can be months old, and what
  // the team controls is how fast it answers once it can see a comment.
  createdAt: string;
  // For Done: the latest decision first.
  updatedAt: string;
};

export type SectionId = "buyers" | "complaints" | "questions" | "other" | "drafting" | "spam" | "done";

export type InboxSection<T> = {
  id: SectionId;
  title: string;
  // Spam and Done start closed, behind a <details>.
  collapsed: boolean;
  items: T[];
};

export type InboxSummary = {
  buyers: number;
  // How long the longest-waiting buyer has waited. Null with no buyers.
  oldestBuyerMs: number | null;
  complaints: number;
  questions: number;
};

const SECTIONS: { id: SectionId; title: string; collapsed: boolean }[] = [
  { id: "buyers", title: "Buyers", collapsed: false },
  { id: "complaints", title: "Complaints", collapsed: false },
  { id: "questions", title: "Questions", collapsed: false },
  { id: "other", title: "Other", collapsed: false },
  { id: "drafting", title: "Being drafted", collapsed: false },
  { id: "spam", title: "Spam", collapsed: true },
  { id: "done", title: "Done", collapsed: true },
];

function sectionOf(c: InboxComment): SectionId {
  if (c.status === "approved" || c.status === "rejected") return "done";
  if (c.status === "new") return "drafting";
  switch (c.label) {
    case "wants_to_buy":
      return "buyers";
    case "complaint":
      return "complaints";
    case "spam":
      return "spam";
    case "other":
      return "other";
    default:
      return "questions"; // "question", and drafts from before labels were required
  }
}

const time = (iso: string) => new Date(iso).getTime();

// Sections in inbox order, empty ones left out. Longest waiting first inside
// each, except Done, which shows the latest decision first.
export function buildInbox<T extends InboxComment>(
  comments: T[],
  now: Date,
): { summary: InboxSummary; sections: InboxSection<T>[] } {
  const byId = new Map<SectionId, T[]>(SECTIONS.map((s) => [s.id, []]));
  for (const c of comments) byId.get(sectionOf(c))!.push(c);

  for (const [id, items] of byId) {
    items.sort((a, b) =>
      id === "done" ? time(b.updatedAt) - time(a.updatedAt) : time(a.createdAt) - time(b.createdAt),
    );
  }

  const buyers = byId.get("buyers")!;
  const summary: InboxSummary = {
    buyers: buyers.length,
    oldestBuyerMs: buyers.length ? Math.max(0, now.getTime() - time(buyers[0].createdAt)) : null,
    complaints: byId.get("complaints")!.length,
    questions: byId.get("questions")!.length,
  };

  const sections = SECTIONS.map((s) => ({ ...s, items: byId.get(s.id)! })).filter((s) => s.items.length > 0);
  return { summary, sections };
}

// "just now", "12 min", "3 h", "4 d". Rounded down: a buyer who has waited
// 59 minutes has not waited an hour.
export function formatAge(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h} h`;
  return `${Math.floor(h / 24)} d`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// The parts of "3 buyers waiting · oldest 12 min · 5 complaints · 9 questions".
// The first part is the headline (bold on the page).
export function summaryParts(s: InboxSummary): string[] {
  const head = s.buyers ? `${plural(s.buyers, "buyer", "buyers")} waiting` : "No buyers waiting";
  const parts = [head];
  if (s.oldestBuyerMs !== null) parts.push(`oldest ${formatAge(s.oldestBuyerMs)}`);
  parts.push(plural(s.complaints, "complaint", "complaints"), plural(s.questions, "question", "questions"));
  return parts;
}

// "12 spam hidden, show" / "40 done, show".
export function collapsedLabel(id: SectionId, count: number): string {
  return id === "spam" ? `${count} spam hidden, show` : `${count} done, show`;
}

// Calmer inbox: how much of each section shows at first.
// Buyers and complaints are the work that matters: always shown in full.
// Longer sections show the longest-waiting few, the rest behind "Show N more".
export const FIRST_SHOWN = 3;

export function shownAtFirst(id: SectionId, count: number): number {
  return id === "buyers" ? count : Math.min(count, FIRST_SHOWN);
}

const NOUN: Record<SectionId, [string, string]> = {
  buyers: ["buyer", "buyers"],
  complaints: ["complaint", "complaints"],
  questions: ["question", "questions"],
  other: ["comment", "comments"],
  drafting: ["comment", "comments"],
  spam: ["spam comment", "spam comments"],
  done: ["reply", "replies"],
};

// "Show 44 more questions".
export function moreLabel(id: SectionId, hidden: number): string {
  const [one, many] = NOUN[id];
  return `Show ${hidden} more ${hidden === 1 ? one : many}`;
}

// The label badge repeats the section title, except where sections mix labels.
export function showsLabelBadge(id: SectionId): boolean {
  return id === "done";
}

// Show "on <post>" only when it changes from the card above.
export function postTitleChanges(titles: string[]): boolean[] {
  return titles.map((t, i) => i === 0 || t !== titles[i - 1]);
}
