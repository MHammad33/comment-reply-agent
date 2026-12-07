import { connectDb } from "@/lib/db";
import { Click, Comment, Post, Reply, type Label, type Platform } from "@/models";

// The Report: what the product did for the brand in the last 7 days.
// summarize() is pure, so the math is unit-tested without a database.

export const REPORT_WINDOW_MS = 7 * 24 * 60 * 60_000;

export type SentReply = { label: Label | null; waitMs: number };

export type ReportInput = {
  // Replies posted in the window, with how long each comment waited.
  sent: SentReply[];
  // Replies a person decided in the window.
  approved: number;
  edited: number;
  // Human clicks on tracked links in the window.
  clicks: number;
};

export type Report = {
  repliesSent: number;
  // Null when nothing was sent.
  medianReplyMs: number | null;
  clicks: number;
  // 0..1, null when nothing was approved or edited.
  withoutEdits: number | null;
  buyersAnswered: number;
  medianBuyerReplyMs: number | null;
};

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function summarize(input: ReportInput): Report {
  const buyers = input.sent.filter((r) => r.label === "wants_to_buy");
  const decided = input.approved + input.edited;
  return {
    repliesSent: input.sent.length,
    medianReplyMs: median(input.sent.map((r) => r.waitMs)),
    clicks: input.clicks,
    withoutEdits: decided ? input.approved / decided : null,
    buyersAnswered: buyers.length,
    medianBuyerReplyMs: median(buyers.map((r) => r.waitMs)),
  };
}

// "45 s", "12 min", "3 h 5 min", "2 d 4 h". Rounded down.
export function formatDuration(ms: number): string {
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s} s`;
  const min = Math.floor(s / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return min % 60 ? `${h} h ${min % 60} min` : `${h} h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d} d ${h % 24} h` : `${d} d`;
}

// platform: only replies and clicks from there (the Report tabs). Default: all.
export async function getReport(now = new Date(), opts: { platform?: Platform } = {}): Promise<Report> {
  await connectDb();
  const since = new Date(now.getTime() - REPORT_WINDOW_MS);
  const scope = opts.platform ? await platformScope(opts.platform) : null;
  const byComment = scope ? { commentId: { $in: scope.commentIds } } : {};
  const byPost = scope ? { postId: { $in: scope.postIds } } : {};

  const [posted, decided, clicks] = await Promise.all([
    Reply.find({ ...byComment, "post.state": "posted", "post.at": { $gte: since, $lte: now } }, { commentId: 1, "post.at": 1 }).lean(),
    Reply.aggregate<{ _id: string; n: number }>([
      { $match: { ...byComment, status: { $in: ["approved", "edited"] } } },
      { $match: { $expr: { $and: [{ $gte: [{ $ifNull: ["$decidedAt", "$updatedAt"] }, since] }, { $lte: [{ $ifNull: ["$decidedAt", "$updatedAt"] }, now] }] } } },
      { $group: { _id: "$status", n: { $sum: 1 } } },
    ]),
    Click.countDocuments({ ...byPost, isBot: false, createdAt: { $gte: since, $lte: now } }),
  ]);

  const comments = await Comment.find({ _id: { $in: posted.map((r) => r.commentId) } }, { label: 1, createdAt: 1 }).lean();
  const byId = new Map(comments.map((c) => [String(c._id), c]));
  const sent: SentReply[] = [];
  for (const r of posted) {
    const c = byId.get(String(r.commentId));
    if (!c || !r.post?.at) continue;
    sent.push({ label: (c.label ?? null) as Label | null, waitMs: Math.max(0, r.post.at.getTime() - c.createdAt.getTime()) });
  }
  const count = (status: string) => decided.find((d) => d._id === status)?.n ?? 0;

  return summarize({ sent, approved: count("approved"), edited: count("edited"), clicks });
}

// The posts and comments of one platform, for filtering replies and clicks.
// Fine for hundreds of documents; at scale, copy platform onto Reply and Click.
export async function platformScope(platform: Platform) {
  const [postIds, commentIds] = await Promise.all([
    Post.find({ platform }).distinct("_id"),
    Comment.find({ platform }).distinct("_id"),
  ]);
  return { postIds, commentIds };
}
