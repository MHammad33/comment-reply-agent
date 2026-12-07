import { connectDb } from "@/lib/db";
import { getBrand } from "@/lib/brand";
import { errInfo, logger } from "@/lib/log";
import { Comment, Post } from "@/models";
import type { Types } from "mongoose";
import { YouTubeError, type YouTubeChannelClient, type YouTubeClient, type YouTubeThread } from "./client";
import { mapThread, videoUrl, type SkipReason } from "./map";

export const DEFAULT_MAX = 200;
export const HARD_MAX = 1000;

export type ImportResult = {
  postId: string;
  videoId: string;
  title: string;
  fetched: number;
  inserted: number;
  existing: number;
  skipped: Record<SkipReason, number>;
  pages: number;
  quotaUnits: number;
  stoppedEarly: boolean;
};

// Imports a video's top-level comments, newest first. Insert-only: a comment
// already in the database is never changed, so drafts and decisions survive a
// re-import. Stops at the first page with nothing new (the rest is older).
export async function importVideoComments(
  client: YouTubeClient,
  videoId: string,
  opts: { max?: number } = {},
): Promise<ImportResult> {
  const max = Math.min(Math.max(1, Math.floor(opts.max ?? DEFAULT_MAX)), HARD_MAX);
  const started = Date.now();
  let quotaUnits = 0;

  try {
    await connectDb();
    const brand = await getBrand();

    quotaUnits += 1;
    const video = await client.getVideo(videoId);

    const post = await Post.findOneAndUpdate(
      { platform: "youtube", externalId: video.id },
      {
        $set: { title: video.title, url: videoUrl(video.id), channelId: video.channelId },
        $setOnInsert: { brandId: brand.id, platform: "youtube", externalId: video.id },
      },
      { upsert: true, returnDocument: "after" },
    );

    const result: ImportResult = {
      postId: String(post!._id),
      videoId: video.id,
      title: video.title,
      fetched: 0,
      inserted: 0,
      existing: 0,
      skipped: { own_channel: 0, empty: 0, too_long: 0 },
      pages: 0,
      quotaUnits,
      stoppedEarly: false,
    };

    let pageToken: string | undefined;
    do {
      quotaUnits += 1;
      const page = await client.listCommentThreads(video.id, { pageToken, maxResults: Math.min(100, max - result.fetched) });
      result.pages += 1;
      result.fetched += page.items.length;

      const { stored, inserted } = await storeThreads(page.items, () => post!._id, video.channelId, result.skipped);
      result.inserted += inserted;
      result.existing += stored - inserted;

      if (stored > 0 && inserted === 0) {
        result.stoppedEarly = true;
        break;
      }
      pageToken = page.nextPageToken;
    } while (pageToken && result.fetched < max);

    result.quotaUnits = quotaUnits;
    logger.info(
      {
        event: "youtube.import",
        videoId: video.id,
        fetched: result.fetched,
        inserted: result.inserted,
        existing: result.existing,
        skipped: result.skipped,
        pages: result.pages,
        quotaUnits,
        stoppedEarly: result.stoppedEarly,
        ms: Date.now() - started,
      },
      "YouTube import finished",
    );
    return result;
  } catch (err) {
    logger.error(
      {
        event: "youtube.error",
        videoId,
        reason: err instanceof YouTubeError ? err.reason : "internal",
        quotaUnits,
        err: errInfo(err),
      },
      "YouTube import failed",
    );
    throw err;
  }
}

// Inserts the threads' top-level comments that are new. Insert-only: a
// comment already stored is left exactly as it is. postIdFor gives the post
// each thread belongs to, or null to skip it (a video we could not look up).
async function storeThreads(
  threads: YouTubeThread[],
  postIdFor: (thread: YouTubeThread) => Types.ObjectId | null,
  channelId: string,
  skipped: Record<SkipReason, number>,
): Promise<{ stored: number; inserted: number }> {
  const now = new Date();
  const ops: Parameters<typeof Comment.bulkWrite>[0] = [];
  for (const thread of threads) {
    const postId = postIdFor(thread);
    if (!postId) continue;
    const mapped = mapThread(thread, channelId);
    if ("skip" in mapped) {
      skipped[mapped.skip] += 1;
      continue;
    }
    const c = mapped.comment;
    ops.push({
      updateOne: {
        filter: { platform: "youtube" as const, externalId: c.externalId },
        // $setOnInsert only: an existing comment is left exactly as it is.
        update: {
          $setOnInsert: {
            postId,
            platform: "youtube" as const,
            externalId: c.externalId,
            authorName: c.authorName,
            text: c.text,
            publishedAt: c.publishedAt,
            status: "new" as const,
            label: null,
            lastError: null,
            attempts: 0,
            // Due now: the drafting queue picks it up with no human action.
            nextAttemptAt: now,
            leaseUntil: null,
            errorKind: null,
            failures: 0,
            // Set here, not by Mongoose: its timestamps option also $sets
            // updatedAt on matched comments, which re-sends every stored
            // comment to the live feed on each re-import.
            createdAt: now,
            updatedAt: now,
          },
        },
        upsert: true,
      },
    });
  }

  // Each page is its own write: a failure on page 3 keeps pages 1 and 2.
  // timestamps: false because createdAt/updatedAt are in $setOnInsert above.
  const write = ops.length ? await Comment.bulkWrite(ops, { ordered: false, timestamps: false }) : null;
  // With ordered: false, Mongoose drops a document that fails casting or a
  // default and reports success. Fail loudly instead of counting it as "existing".
  const dropped = (write as { mongoose?: { validationErrors?: unknown[] } } | null)?.mongoose?.validationErrors ?? [];
  if (dropped.length) throw new Error(`Import could not store ${dropped.length} comment(s): ${String(dropped[0])}`);
  return { stored: ops.length, inserted: write?.upsertedCount ?? 0 };
}

export type ChannelImportResult = {
  channelId: string;
  fetched: number;
  inserted: number;
  existing: number;
  videos: number;
  skipped: Record<SkipReason, number>;
  pages: number;
  quotaUnits: number;
  stoppedEarly: boolean;
};

// Imports new top-level comments from every video on the connected channel,
// newest first, in one list instead of one per video. Each new video becomes
// a post (title from a batched videos call). Stops at the first page with
// nothing new, like the single-video import.
export async function importChannelComments(
  client: YouTubeChannelClient,
  channelId: string,
  opts: { max?: number } = {},
): Promise<ChannelImportResult> {
  const max = Math.min(Math.max(1, Math.floor(opts.max ?? DEFAULT_MAX)), HARD_MAX);
  const started = Date.now();
  const result: ChannelImportResult = {
    channelId,
    fetched: 0,
    inserted: 0,
    existing: 0,
    videos: 0,
    skipped: { own_channel: 0, empty: 0, too_long: 0 },
    pages: 0,
    quotaUnits: 0,
    stoppedEarly: false,
  };

  try {
    await connectDb();
    const brand = await getBrand();
    const postIds = new Map<string, Types.ObjectId>();

    let pageToken: string | undefined;
    do {
      result.quotaUnits += 1;
      const page = await client.listChannelCommentThreads(channelId, { pageToken, maxResults: Math.min(100, max - result.fetched) });
      result.pages += 1;
      result.fetched += page.items.length;

      // Posts for the videos on this page: stored ones first, then one
      // videos call (1 unit, up to 50 ids) for the rest.
      const videoIds = [...new Set(page.items.map((t) => t.snippet.videoId).filter((id): id is string => !!id))].filter(
        (id) => !postIds.has(id),
      );
      if (videoIds.length) {
        const known = await Post.find({ platform: "youtube", externalId: { $in: videoIds } }, { externalId: 1 }).lean();
        for (const p of known) postIds.set(p.externalId, p._id);
        const unknown = videoIds.filter((id) => !postIds.has(id));
        for (let i = 0; i < unknown.length; i += 50) {
          result.quotaUnits += 1;
          for (const video of await client.getVideos(unknown.slice(i, i + 50))) {
            const post = await Post.findOneAndUpdate(
              { platform: "youtube", externalId: video.id },
              {
                $set: { title: video.title, url: videoUrl(video.id), channelId: video.channelId },
                $setOnInsert: { brandId: brand.id, platform: "youtube", externalId: video.id },
              },
              { upsert: true, returnDocument: "after" },
            );
            postIds.set(video.id, post!._id);
            result.videos += 1;
          }
        }
      }

      const { stored, inserted } = await storeThreads(
        page.items,
        (t) => (t.snippet.videoId ? (postIds.get(t.snippet.videoId) ?? null) : null),
        channelId,
        result.skipped,
      );
      result.inserted += inserted;
      result.existing += stored - inserted;

      if (stored > 0 && inserted === 0) {
        result.stoppedEarly = true;
        break;
      }
      pageToken = page.nextPageToken;
    } while (pageToken && result.fetched < max);

    logger.info(
      { event: "youtube.channel_import", ...result, ms: Date.now() - started },
      "YouTube channel import finished",
    );
    return result;
  } catch (err) {
    logger.error(
      {
        event: "youtube.error",
        channelId,
        reason: err instanceof YouTubeError ? err.reason : "internal",
        quotaUnits: result.quotaUnits,
        err: errInfo(err),
      },
      "YouTube channel import failed",
    );
    throw err;
  }
}
