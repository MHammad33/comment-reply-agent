import { connectDb } from "@/lib/db";
import { getBrand } from "@/lib/brand";
import { errInfo, logger } from "@/lib/log";
import { Comment, Post } from "@/models";
import { YouTubeError, type YouTubeClient } from "./client";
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

      const now = new Date();
      const ops: Parameters<typeof Comment.bulkWrite>[0] = [];
      for (const thread of page.items) {
        const mapped = mapThread(thread, video.channelId);
        if ("skip" in mapped) {
          result.skipped[mapped.skip] += 1;
          continue;
        }
        const c = mapped.comment;
        ops.push({
          updateOne: {
            filter: { platform: "youtube" as const, externalId: c.externalId },
            // $setOnInsert only: an existing comment is left exactly as it is.
            update: {
              $setOnInsert: {
                postId: post!._id,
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
      const inserted = write?.upsertedCount ?? 0;
      result.inserted += inserted;
      result.existing += ops.length - inserted;

      if (ops.length > 0 && inserted === 0) {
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
