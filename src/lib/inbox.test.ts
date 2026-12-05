import { describe, expect, it } from "vitest";
import { buildInbox, collapsedLabel, formatAge, summaryParts, type InboxComment } from "./inbox";

const NOW = new Date("2026-12-05T12:00:00Z");
const minAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();

type C = InboxComment & { name: string };
const c = (name: string, status: C["status"], label: C["label"], createdMin: number, updatedMin = createdMin): C => ({
  name, status, label, createdAt: minAgo(createdMin), updatedAt: minAgo(updatedMin),
});

const comments: C[] = [
  c("q-new", "drafted", "question", 2),
  c("buyer-new", "drafted", "wants_to_buy", 3),
  c("spam", "drafted", "spam", 50),
  c("other", "drafted", "other", 40),
  c("buyer-old", "drafted", "wants_to_buy", 12),
  c("complaint", "drafted", "complaint", 7),
  c("queued", "new", null, 1),
  c("approved-early", "approved", "question", 300, 200),
  c("rejected-late", "rejected", "spam", 100, 5),
  c("q-old", "drafted", "question", 30),
  c("legacy", "drafted", null, 20), // drafted before labels were required
];

describe("buildInbox", () => {
  const { summary, sections } = buildInbox(comments, NOW);
  const names = (id: string) => sections.find((s) => s.id === id)!.items.map((i) => i.name);

  it("puts sections in buyer-first order", () => {
    expect(sections.map((s) => s.id)).toEqual(["buyers", "complaints", "questions", "other", "drafting", "spam", "done"]);
  });

  it("shows the longest-waiting comment first in each section, by arrival in the inbox", () => {
    expect(names("buyers")).toEqual(["buyer-old", "buyer-new"]);
    expect(names("questions")).toEqual(["q-old", "legacy", "q-new"]);
  });

  it("shows the latest decision first in Done", () => {
    expect(names("done")).toEqual(["rejected-late", "approved-early"]);
  });

  it("collapses only Spam and Done", () => {
    expect(sections.filter((s) => s.collapsed).map((s) => s.id)).toEqual(["spam", "done"]);
  });

  it("counts drafted, undecided comments in the summary", () => {
    expect(summary).toEqual({ buyers: 2, oldestBuyerMs: 12 * 60_000, complaints: 1, questions: 3 });
    expect(summaryParts(summary)).toEqual(["2 buyers waiting", "oldest 12 min", "1 complaint", "3 questions"]);
  });

  it("leaves out empty sections and says when no buyer is waiting", () => {
    const r = buildInbox([c("q", "drafted", "question", 5)], NOW);
    expect(r.sections.map((s) => s.id)).toEqual(["questions"]);
    expect(summaryParts(r.summary)).toEqual(["No buyers waiting", "0 complaints", "1 question"]);
  });

  it("counts waiting from createdAt, not from when the comment was posted", () => {
    // An imported YouTube comment posted months ago that reached the inbox 4 minutes ago.
    const imported = { ...c("yt", "drafted", "wants_to_buy", 4), publishedAt: "2026-06-01T00:00:00Z" };
    expect(summaryParts(buildInbox([imported], NOW).summary)[1]).toBe("oldest 4 min");
  });
});

describe("formatAge", () => {
  it.each([
    [0, "just now"], [59_000, "just now"], [60_000, "1 min"], [59 * 60_000, "59 min"],
    [60 * 60_000, "1 h"], [47 * 3600_000, "47 h"], [48 * 3600_000, "2 d"],
  ])("%i ms -> %s", (ms, text) => expect(formatAge(ms)).toBe(text));
});

describe("collapsedLabel", () => {
  it("reads like the design", () => {
    expect(collapsedLabel("spam", 12)).toBe("12 spam hidden, show");
    expect(collapsedLabel("done", 40)).toBe("40 done, show");
  });
});
