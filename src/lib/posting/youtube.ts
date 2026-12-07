import { z } from "zod";
import { OAuthError, accessTokenSource, type AccessTokenSource, type YouTubeConnection } from "@/lib/youtube/oauth";
import type { PostingAdapter } from "./adapters";
import { COMMENTS_URL, commentListParams, parseCommentList } from "@/lib/youtube/client";
import { sameText } from "@/lib/youtube/changes";
import { CommentEditedError, PostingError } from "./outcome";

// Posts a reply with comments.insert (50 quota units): snippet.parentId is the
// YouTube comment id, snippet.textOriginal the approved text.
const INSERT_URL = "https://www.googleapis.com/youtube/v3/comments?part=snippet";
const TIMEOUT_MS = 20_000;

const insertedSchema = z.object({ id: z.string() });
const errorSchema = z.object({
  error: z.object({
    code: z.number().optional(),
    message: z.string().optional(),
    errors: z.array(z.object({ reason: z.string().optional(), message: z.string().optional() })).optional(),
  }),
});

export function createYouTubeAdapter(
  conn: YouTubeConnection,
  fetchImpl: typeof fetch = fetch,
  tokens: AccessTokenSource = accessTokenSource(conn, fetchImpl),
): PostingAdapter {
  return {
    name: "YouTube",

    // Key invariant: never reply under someone else's video, even though the
    // login could. Posts imported before Day 6 have no channelId: never posted.
    cannotPost(target) {
      return target.postChannelId === conn.channelId ? null : "This video isn't on your connected channel.";
    },

    async postReply(target) {
      let token: string;
      try {
        token = await tokens.get();
      } catch (err) {
        // Nothing was sent to YouTube yet.
        if (err instanceof OAuthError && (err.code === "invalid_grant" || err.code === "unauthorized_client" || err.code === "invalid_client")) {
          throw new PostingError("auth", err.code);
        }
        throw new PostingError("not_sent", err instanceof Error ? err.message : String(err));
      }

      // Re-read the comment first (1 quota unit): never post under a comment
      // that was deleted, or edited since the reply was approved.
      await checkComment(target.commentExternalId, target.commentText, token, fetchImpl);

      // A network error or timeout here is thrown as is: the reply may have posted.
      const res = await fetchImpl(INSERT_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ snippet: { parentId: target.commentExternalId, textOriginal: target.text } }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });

      if (res.ok) {
        const { id } = insertedSchema.parse(await res.json());
        return {
          platformReplyId: id,
          url: `https://www.youtube.com/watch?v=${encodeURIComponent(target.postExternalId)}&lc=${encodeURIComponent(id)}`,
        };
      }
      throw await toPostingError(res);
    },
  };
}

async function checkComment(commentId: string, approvedFor: string, token: string, fetchImpl: typeof fetch) {
  let res: Response;
  try {
    res = await fetchImpl(`${COMMENTS_URL}?${commentListParams([commentId])}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    // Nothing was posted yet.
    throw new PostingError("not_sent", err instanceof Error ? err.message : String(err));
  }
  if (!res.ok) throw await toPostingError(res);
  const [live] = parseCommentList(await res.json());
  if (!live) throw new PostingError("gone", "commentNotFound");
  if (live.text && !sameText(live.text, approvedFor)) throw new CommentEditedError(live.text.trim());
}

// Google's error to what the queue does next. 5xx is left ambiguous on purpose.
async function toPostingError(res: Response): Promise<Error> {
  const body = errorSchema.safeParse(await res.json().catch(() => null));
  const reason = body.success ? (body.data.error.errors?.[0]?.reason ?? "") : "";
  const message = (body.success && body.data.error.message) || `HTTP ${res.status}`;

  if (res.status >= 500) return new Error(`YouTube error ${res.status}: ${message}`);
  if (reason === "quotaExceeded" || reason === "dailyLimitExceeded") return new PostingError("quota", reason);
  if (res.status === 429 || reason === "rateLimitExceeded" || reason === "userRateLimitExceeded") {
    return new PostingError("rate_limited", reason || "429", retryAfter(res.headers.get("retry-after")));
  }
  if (res.status === 401 || reason === "authError") return new PostingError("auth", reason || "401");
  if (res.status === 404 || reason === "commentNotFound" || reason === "parentCommentNotFound" || reason === "commentsDisabled" || reason === "videoNotFound") {
    return new PostingError("gone", reason || "404");
  }
  // Any other 4xx: YouTube refused this reply, so it did not post.
  return new PostingError("rejected", message);
}

function retryAfter(header: string | null): Date | null {
  if (!header) return null;
  const secs = Number(header);
  if (Number.isFinite(secs)) return new Date(Date.now() + secs * 1000);
  const at = new Date(header);
  return Number.isNaN(at.getTime()) ? null : at;
}
