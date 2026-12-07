import { connectDb } from "@/lib/db";
import { errInfo, logger } from "@/lib/log";
import { draftPending, type DraftRun } from "@/lib/drafting/queue";
import { postPending, type PostRun } from "@/lib/posting/queue";
import type { Adapters } from "@/lib/posting/adapters";
import type { LlmConfig } from "@/lib/ai/config";
import { createYouTubeClient, type YouTubeClient } from "@/lib/youtube/client";
import { importVideoComments } from "@/lib/youtube/import";
import { parseVideoId } from "@/lib/youtube/map";
import { Post } from "@/models";
import type { YouTubeChannelClient } from "@/lib/youtube/client";
import { CHANNEL_IMPORT_EVERY_MS, syncConnectedChannel } from "@/lib/youtube/channelSync";

// One run of the background loop: import the watched YouTube videos when due,
// post approved replies, then draft new comments with the time left.
// Called every minute by Cloud Scheduler (POST /api/jobs/tick) and by
// `npm run worker` locally. Each step runs in its own try: a quota error on
// import never stops posting or drafting.

export const IMPORT_EVERY_MS = 5 * 60_000;
// Newest comments per watched video per import. Re-imports stop at the first known page.
const IMPORT_MAX = 100;
const BUDGET_MS = 50_000;

export type TickOptions = {
  now?: () => Date;
  // Defaults from env: YOUTUBE_WATCH_VIDEO_IDS and YOUTUBE_API_KEY.
  watchVideoIds?: string[];
  youtube?: YouTubeClient | null;
  // For the channel saved by Connect YouTube. Default: from YOUTUBE_API_KEY.
  channelYoutube?: YouTubeChannelClient | null;
  adapters?: Adapters;
  draftConfig?: LlmConfig;
  budgetMs?: number;
};

export type TickResult = {
  imported: { videoId: string; inserted: number }[];
  importSkipped: number;
  posted: PostRun | null;
  drafted: DraftRun | null;
  // One plain line per failed step. Never contains secrets.
  errors: string[];
};

export function watchedVideoIds(env: Record<string, string | undefined> = process.env): string[] {
  const ids = (env.YOUTUBE_WATCH_VIDEO_IDS ?? "")
    .split(",")
    .map((s) => parseVideoId(s))
    .filter((id): id is string => !!id);
  return [...new Set(ids)];
}

function youtubeFromEnv(): YouTubeClient | null {
  const key = process.env.YOUTUBE_API_KEY?.trim();
  return key ? createYouTubeClient(key) : null;
}

export async function runTick(opts: TickOptions = {}): Promise<TickResult> {
  const now = opts.now ?? (() => new Date());
  const started = Date.now();
  const budget = opts.budgetMs ?? BUDGET_MS;
  const result: TickResult = { imported: [], importSkipped: 0, posted: null, drafted: null, errors: [] };
  await connectDb();

  // 1. Import watched videos that are due.
  const ids = opts.watchVideoIds ?? watchedVideoIds();
  if (ids.length) {
    const client = opts.youtube !== undefined ? opts.youtube : youtubeFromEnv();
    if (!client) {
      result.errors.push("import: YOUTUBE_API_KEY is not set");
    } else {
      for (const videoId of ids) {
        try {
          const post = await Post.findOne({ platform: "youtube", externalId: videoId }, { lastImportedAt: 1 }).lean();
          const last = post?.lastImportedAt?.getTime() ?? 0;
          if (now().getTime() - last < IMPORT_EVERY_MS) {
            result.importSkipped += 1;
            continue;
          }
          try {
            const r = await importVideoComments(client, videoId, { max: IMPORT_MAX });
            result.imported.push({ videoId, inserted: r.inserted });
          } finally {
            await Post.updateOne({ platform: "youtube", externalId: videoId }, { $set: { lastImportedAt: now() } });
          }
        } catch (err) {
          result.errors.push(`import ${videoId}: ${errInfo(err).message}`);
        }
      }
    }
  }

  // 1b. Import the whole connected channel (Connect YouTube) when due.
  try {
    const sync = await syncConnectedChannel({ now: now(), everyMs: CHANNEL_IMPORT_EVERY_MS, client: opts.channelYoutube });
    if (sync.ran) {
      result.imported.push({ videoId: `channel:${sync.channelId}`, inserted: sync.inserted });
      if (sync.error) result.errors.push(`import channel: ${sync.error}`);
    } else if (sync.reason === "not_due") {
      result.importSkipped += 1;
    } else if (sync.reason === "no_api_key") {
      result.errors.push("import channel: YOUTUBE_API_KEY is not set");
    }
  } catch (err) {
    result.errors.push(`import channel: ${errInfo(err).message}`);
  }

  // 2. Post approved replies.
  try {
    result.posted = await postPending({ now, adapters: opts.adapters });
  } catch (err) {
    result.errors.push(`post: ${errInfo(err).message}`);
  }

  // 3. Draft with the time that is left.
  const left = budget - (Date.now() - started);
  if (left > 1000) {
    try {
      result.drafted = await draftPending({ now, config: opts.draftConfig, maxMs: left });
    } catch (err) {
      // No server key configured, for example: comments stay queued.
      result.errors.push(`draft: ${errInfo(err).message}`);
    }
  }

  logger.info(
    {
      event: "jobs.tick",
      imported: result.imported,
      importSkipped: result.importSkipped,
      posted: result.posted,
      drafted: result.drafted && { drafted: result.drafted.drafted, failed: result.drafted.failed, remaining: result.drafted.remaining },
      errors: result.errors,
      ms: Date.now() - started,
    },
    "Tick finished",
  );
  return result;
}
