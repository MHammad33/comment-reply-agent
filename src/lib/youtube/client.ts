import { z } from "zod";

const API = "https://www.googleapis.com/youtube/v3";
const TIMEOUT_MS = 15_000;

// Only the fields we use. zod drops the rest, and fails loudly if these change.
const videoListSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      snippet: z.object({ title: z.string(), channelId: z.string(), channelTitle: z.string().optional() }),
    }),
  ),
});

const threadSchema = z.object({
  id: z.string(),
  snippet: z.object({
    videoId: z.string().optional(),
    channelId: z.string().optional(),
    totalReplyCount: z.number().optional(),
    topLevelComment: z.object({
      id: z.string(),
      snippet: z.object({
        authorDisplayName: z.string().default(""),
        authorChannelId: z.object({ value: z.string() }).optional(),
        textOriginal: z.string().default(""),
        publishedAt: z.string(),
        likeCount: z.number().optional(),
      }),
    }),
  }),
});

const commentListSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      snippet: z.object({ textOriginal: z.string().optional(), textDisplay: z.string().optional() }),
    }),
  ),
});

export type YouTubeCommentText = { id: string; text: string | null };

// The comments that still exist, with their current text. Missing ids were
// deleted (or hidden). text is null when YouTube does not return the raw text.
export function parseCommentList(json: unknown): YouTubeCommentText[] {
  return commentListSchema.parse(json).items.map((c) => ({ id: c.id, text: c.snippet.textOriginal ?? null }));
}

export const COMMENTS_URL = "https://www.googleapis.com/youtube/v3/comments";

export function commentListParams(ids: string[]): URLSearchParams {
  return new URLSearchParams({ part: "snippet", id: ids.join(","), textFormat: "plainText" });
}

const threadPageSchema = z.object({
  nextPageToken: z.string().optional(),
  items: z.array(threadSchema),
});

export type YouTubeVideo = { id: string; title: string; channelId: string; channelTitle: string };
export type YouTubeThread = z.infer<typeof threadSchema>;
export type YouTubeThreadPage = z.infer<typeof threadPageSchema>;

// Injected into the importer, so tests can pass a stub and never call Google.
export interface YouTubeClient {
  getVideo(videoId: string): Promise<YouTubeVideo>;
  listCommentThreads(videoId: string, opts: { pageToken?: string; maxResults: number }): Promise<YouTubeThreadPage>;
}

// Whole-channel import (Connect YouTube). Separate from YouTubeClient so the
// single-video stubs in tests stay as they are.
export interface YouTubeChannelClient {
  // Up to 50 ids per call, 1 quota unit. Unknown ids are left out.
  getVideos(videoIds: string[]): Promise<YouTubeVideo[]>;
  // Comment threads on every video of the channel, newest first.
  listChannelCommentThreads(channelId: string, opts: { pageToken?: string; maxResults: number }): Promise<YouTubeThreadPage>;
  // Up to 50 comments by id, 1 quota unit. Deleted ones are left out.
  getComments(commentIds: string[]): Promise<YouTubeCommentText[]>;
}

// A YouTube API failure with Google's reason code (commentsDisabled, quotaExceeded...).
export class YouTubeError extends Error {
  constructor(
    public readonly reason: string,
    message: string,
    public readonly status: number | null = null,
  ) {
    super(message);
    this.name = "YouTubeError";
  }
}

const FRIENDLY: Record<string, string> = {
  videoNotFound: "Video not found. Check the URL or id.",
  commentsDisabled: "This video has comments turned off.",
  quotaExceeded: "The YouTube API daily quota is used up. It resets at midnight Pacific time.",
  rateLimitExceeded: "YouTube is rate limiting requests. Wait a minute and try again.",
  keyInvalid: "YOUTUBE_API_KEY is not valid. Check it in Google Cloud and .env.local.",
  forbidden: "YouTube refused the request. Is the YouTube Data API v3 enabled for this key?",
};

const errorBodySchema = z.object({
  error: z.object({
    code: z.number().optional(),
    message: z.string().optional(),
    errors: z.array(z.object({ reason: z.string().optional() })).optional(),
    status: z.string().optional(),
  }),
});

export function createYouTubeClient(apiKey: string, fetchImpl: typeof fetch = fetch): YouTubeClient & YouTubeChannelClient {
  // The key goes in a header, never the URL, so it cannot leak through logs or errors.
  async function get(path: string, params: Record<string, string>, attempt = 0): Promise<unknown> {
    const url = `${API}/${path}?${new URLSearchParams(params)}`;
    let res: Response;
    try {
      res = await fetchImpl(url, {
        headers: { "X-Goog-Api-Key": apiKey, Accept: "application/json" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new YouTubeError("network", `Could not reach the YouTube API: ${redact(msg, apiKey)}`);
    }

    if (res.ok) return res.json();

    // One retry on server errors. Never on 4xx: quota errors get worse with retries.
    if (res.status >= 500 && attempt === 0) return get(path, params, 1);

    const body = errorBodySchema.safeParse(await res.json().catch(() => null));
    // A bad key comes back as 400 with reason "badRequest", so check the message first.
    const reason =
      (res.status === 400 && body.success && /api key/i.test(body.data.error.message ?? "") ? "keyInvalid" : "") ||
      (body.success && body.data.error.errors?.[0]?.reason) ||
      (body.success && body.data.error.status === "PERMISSION_DENIED" ? "forbidden" : "") ||
      `http${res.status}`;
    const detail = body.success ? body.data.error.message : undefined;
    const message = FRIENDLY[reason] ?? `YouTube API error ${res.status}${detail ? `: ${detail}` : ""}`;
    throw new YouTubeError(reason, redact(message, apiKey), res.status);
  }

  return {
    async getVideo(videoId) {
      const data = videoListSchema.parse(await get("videos", { part: "snippet", id: videoId }));
      const v = data.items[0];
      if (!v) throw new YouTubeError("videoNotFound", FRIENDLY.videoNotFound, 404);
      return { id: v.id, title: v.snippet.title, channelId: v.snippet.channelId, channelTitle: v.snippet.channelTitle ?? "" };
    },
    async listCommentThreads(videoId, { pageToken, maxResults }) {
      const params: Record<string, string> = {
        part: "snippet",
        videoId,
        maxResults: String(Math.min(Math.max(maxResults, 1), 100)),
        order: "time", // newest first: lets a re-import stop at the first known page
        textFormat: "plainText",
      };
      if (pageToken) params.pageToken = pageToken;
      return threadPageSchema.parse(await get("commentThreads", params));
    },
    async getVideos(videoIds) {
      const ids = [...new Set(videoIds)].slice(0, 50);
      if (!ids.length) return [];
      const data = videoListSchema.parse(await get("videos", { part: "snippet", id: ids.join(","), maxResults: "50" }));
      return data.items.map((v) => ({ id: v.id, title: v.snippet.title, channelId: v.snippet.channelId, channelTitle: v.snippet.channelTitle ?? "" }));
    },
    async getComments(commentIds) {
      const ids = [...new Set(commentIds)].slice(0, 50);
      if (!ids.length) return [];
      return parseCommentList(await get("comments", Object.fromEntries(commentListParams(ids))));
    },
    async listChannelCommentThreads(channelId, { pageToken, maxResults }) {
      const params: Record<string, string> = {
        part: "snippet",
        allThreadsRelatedToChannelId: channelId,
        maxResults: String(Math.min(Math.max(maxResults, 1), 100)),
        order: "time",
        textFormat: "plainText",
      };
      if (pageToken) params.pageToken = pageToken;
      return threadPageSchema.parse(await get("commentThreads", params));
    },
  };
}

function redact(text: string, apiKey: string): string {
  return apiKey ? text.split(apiKey).join("[redacted]") : text;
}
