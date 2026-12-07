import { connectDb } from "@/lib/db";
import { isHttpUrl } from "@/lib/brand";
import { Click, Comment, Link, Post, type Label, type Platform } from "@/models";
import { platformScope } from "@/lib/report";
import { errInfo, logger } from "@/lib/log";

// Link preview fetchers, crawlers and scripts. They open a link when someone
// pastes it, not when a person clicks it. Empty user agents count as bots too.
// Only exact crawler tokens: in-app browsers (LinkedInApp, Instagram, X) are
// real people, and those clicks matter most for replies on social posts.
const BOT_UA = new RegExp(
  [
    "Slackbot",
    "Slack-ImgProxy",
    "facebookexternalhit",
    "facebookcatalog",
    "Twitterbot",
    "LinkedInBot",
    "Discordbot",
    "WhatsApp/",
    "TelegramBot",
    "SkypeUriPreview",
    "redditbot",
    "Pinterestbot",
    "Embedly",
    "Googlebot",
    "bingbot",
    "DuckDuckBot",
    "YandexBot",
    "Baiduspider",
    "Applebot",
    "GPTBot",
    "ClaudeBot",
    "curl/",
    "Wget/",
    "python-requests",
    "HeadlessChrome",
  ].join("|"),
  "i",
);

export function isBotUserAgent(ua: string | null): boolean {
  return !ua || BOT_UA.test(ua);
}

const SLUG_RE = /^[A-Za-z0-9]{8}$/;

// Records one click and returns where to send the visitor.
// Null for an unknown slug. A failed click write never blocks the redirect.
export async function recordClick(slug: string, userAgent: string | null): Promise<string | null> {
  if (!SLUG_RE.test(slug)) return null;
  await connectDb();
  const link = await Link.findOne({ slug }).lean();
  if (!link || !isHttpUrl(link.targetUrl)) return null;

  try {
    await Click.create({
      linkId: link._id,
      postId: link.postId,
      label: link.label,
      userAgent: userAgent ? userAgent.slice(0, 300) : null,
      isBot: isBotUserAgent(userAgent),
    });
  } catch (err) {
    logger.error({ event: "click.error", slug, err: errInfo(err) }, "Could not record click");
    return link.targetUrl;
  }
  // No user agent or IP in logs: the click document has what the dashboard needs.
  logger.info({ event: "click", slug, isBot: isBotUserAgent(userAgent) }, "Tracked link clicked");
  return link.targetUrl;
}

export type ClickStats = {
  humanClicks: number;
  botClicks: number;
  linksCreated: number;
  byLabel: { label: Label; clicks: number }[];
  byPost: { postId: string; title: string; clicks: number }[];
  recentLinks: {
    slug: string;
    label: Label;
    authorName: string;
    clicks: number;
    lastClickAt: string | null;
    createdAt: string;
  }[];
};

// Dashboard numbers. Clicks carry postId and label, so grouping needs no joins.
// platform: only clicks on that platform's posts (the Report tabs). Default: all.
export async function getClickStats(opts: { platform?: Platform } = {}): Promise<ClickStats> {
  await connectDb();
  const byPost = opts.platform ? { postId: { $in: (await platformScope(opts.platform)).postIds } } : {};

  const [facets, botClicks, linksCreated, links] = await Promise.all([
    Click.aggregate<{
      total: { n: number }[];
      byLabel: { _id: Label; clicks: number }[];
      byPost: { _id: unknown; clicks: number }[];
    }>([
      { $match: { ...byPost, isBot: false } },
      {
        $facet: {
          total: [{ $count: "n" }],
          byLabel: [{ $group: { _id: "$label", clicks: { $sum: 1 } } }, { $sort: { clicks: -1 } }],
          byPost: [{ $group: { _id: "$postId", clicks: { $sum: 1 } } }, { $sort: { clicks: -1 } }],
        },
      },
    ]),
    Click.countDocuments({ ...byPost, isBot: true }),
    Link.countDocuments(byPost),
    Link.find(byPost, { slug: 1, label: 1, commentId: 1, createdAt: 1 }).sort({ createdAt: -1 }).limit(20).lean(),
  ]);
  const f = facets[0];

  const linkIds = links.map((l) => l._id);
  const [perLink, comments, posts] = await Promise.all([
    Click.aggregate<{ _id: unknown; clicks: number; last: Date }>([
      { $match: { linkId: { $in: linkIds }, isBot: false } },
      { $group: { _id: "$linkId", clicks: { $sum: 1 }, last: { $max: "$createdAt" } } },
    ]),
    Comment.find({ _id: { $in: links.map((l) => l.commentId) } }, { authorName: 1 }).lean(),
    Post.find({ _id: { $in: f.byPost.map((p) => p._id) } }, { title: 1 }).lean(),
  ]);
  const clicksByLink = new Map(perLink.map((p) => [String(p._id), p]));
  const authorById = new Map(comments.map((c) => [String(c._id), c.authorName]));
  const titleById = new Map(posts.map((p) => [String(p._id), p.title]));

  return {
    humanClicks: f.total[0]?.n ?? 0,
    botClicks,
    linksCreated,
    byLabel: f.byLabel.map((l) => ({ label: l._id, clicks: l.clicks })),
    byPost: f.byPost.map((p) => ({
      postId: String(p._id),
      title: titleById.get(String(p._id)) ?? "(deleted post)",
      clicks: p.clicks,
    })),
    recentLinks: links.map((l) => {
      const c = clicksByLink.get(String(l._id));
      return {
        slug: l.slug,
        label: l.label,
        authorName: authorById.get(String(l.commentId)) ?? "(deleted comment)",
        clicks: c?.clicks ?? 0,
        lastClickAt: c?.last ? c.last.toISOString() : null,
        createdAt: l.createdAt.toISOString(),
      };
    }),
  };
}
