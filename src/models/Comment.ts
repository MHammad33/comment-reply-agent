import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { COMMENT_STATUSES, LABELS, PLATFORMS, PROVIDER_ERROR_KINDS } from "./constants";

const commentSchema = new Schema(
  {
    postId: { type: Schema.Types.ObjectId, ref: "Post", required: true },
    platform: { type: String, enum: PLATFORMS, required: true },
    externalId: { type: String, required: true },
    authorName: { type: String, required: true },
    text: { type: String, required: true },
    status: { type: String, enum: COMMENT_STATUSES, default: "new", required: true },
    // Set by the AI on Day 2. Lives on the comment because every list view reads it.
    label: { type: String, enum: [...LABELS, null], default: null },
    publishedAt: { type: Date, required: true },
    // Last drafting failure as a plain message, cleared on success. Shown to the reviewer.
    lastError: { type: String, default: null },
    attempts: { type: Number, default: 0 },

    // Drafting queue (src/lib/drafting/queue.ts).
    // When the next automatic attempt may run. Null on a "new" comment means
    // the queue gave up and a person has to click "Draft reply".
    nextAttemptAt: {
      type: Date,
      // `this` is null when Mongoose fills defaults for an upsert (bulkWrite).
      // Throwing there makes an unordered bulkWrite drop the insert silently.
      default: function (this: { status?: string } | null) {
        return !this || this.status === "new" || this.status === undefined ? new Date() : null;
      },
    },
    // A worker holds the comment until then, so nobody drafts it twice.
    leaseUntil: { type: Date, default: null },
    errorKind: { type: String, enum: [...PROVIDER_ERROR_KINDS, null], default: null },
    // Failures in a row that count toward giving up (rate limits do not).
    failures: { type: Number, default: 0 },

    // Changes on the platform after import (src/lib/youtube/changes.ts).
    // removedAt: deleted there before anyone replied; the inbox hides it.
    removedAt: { type: Date, default: null },
    // editedAt: the author changed the text; it was drafted again.
    editedAt: { type: Date, default: null },
    // A visitor taking the tour said this YouTube comment is theirs, and may
    // approve its draft once (src/lib/tourClaim.ts). One visitor per comment.
    tourClaimedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

commentSchema.index({ platform: 1, externalId: 1 }, { unique: true });
commentSchema.index({ postId: 1, publishedAt: -1 });
// The live feed polls for comments changed after a cursor.
commentSchema.index({ updatedAt: 1 });
// The drafting queue claims the oldest due "new" comment.
commentSchema.index({ status: 1, nextAttemptAt: 1 });

export type CommentDoc = InferSchemaType<typeof commentSchema>;
export const Comment: Model<CommentDoc> = models.Comment ?? model("Comment", commentSchema);
