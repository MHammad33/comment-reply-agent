import { describe, expect, it, vi } from "vitest";
import { approveReply } from "@/lib/drafts";
import { listComments } from "@/lib/comments";
import { postPending } from "@/lib/posting/queue";
import { CommentEditedError } from "@/lib/posting/outcome";
import type { PostingAdapter } from "@/lib/posting/adapters";
import { refreshOpenComments } from "@/lib/youtube/changes";
import { Comment, Link, Reply } from "@/models";
import { draftedComment, seedBrandAndPost, setupTestDb } from "./db";

setupTestDb();

// A drafted YouTube comment with a buyer draft (gets a tracked link on approval).
async function youtubeComment(text: string) {
  const { post } = await seedBrandAndPost();
  const c = await draftedComment(post._id, { text });
  await Comment.updateOne({ _id: c.comment._id }, { platform: "youtube" });
  return c;
}

const lookup = (live: Record<string, string | null>) => ({
  getComments: vi.fn(async (ids: string[]) => ids.filter((id) => id in live).map((id) => ({ id, text: live[id] }))),
});

describe("comments edited or deleted on YouTube", () => {
  it("hides a deleted comment and drops its draft", async () => {
    const c = await youtubeComment("Where can I try it?");
    const r = await refreshOpenComments(lookup({}), new Date());
    expect(r).toEqual({ checked: 1, removed: 1, edited: 0 });
    expect(await Reply.countDocuments({ commentId: c.comment._id })).toBe(0);
    expect(await listComments()).toHaveLength(0);
  });

  it("takes the new text of an edited comment and drafts it again", async () => {
    const c = await youtubeComment("Where can I try it?");
    const r = await refreshOpenComments(lookup({ [c.comment.externalId]: "This is a scam" }), new Date());
    expect(r).toMatchObject({ edited: 1, removed: 0 });

    const after = (await Comment.findById(c.comment._id).lean())!;
    expect(after).toMatchObject({ text: "This is a scam", status: "new", label: null });
    expect(after.editedAt).toBeInstanceOf(Date);
    expect(after.nextAttemptAt).toBeInstanceOf(Date);
    expect(await Reply.countDocuments({ commentId: c.comment._id })).toBe(0);
    expect((await listComments())[0]).toMatchObject({ text: "This is a scam", editedAt: expect.any(String), reply: null });
  });

  it("leaves unchanged comments, spacing changes and unknown text alone", async () => {
    const c = await youtubeComment("Where can I try it?");
    const r = await refreshOpenComments(lookup({ [c.comment.externalId]: "  Where can I   try it? " }), new Date());
    expect(r).toEqual({ checked: 1, removed: 0, edited: 0 });
    expect(await refreshOpenComments(lookup({ [c.comment.externalId]: null }), new Date())).toMatchObject({ edited: 0 });
    expect(await Reply.countDocuments({ commentId: c.comment._id })).toBe(1);
  });

  it("never checks sandbox or decided comments", async () => {
    const yt = await youtubeComment("hi");
    await draftedComment(yt.comment.postId);
    await approveReply(yt.replyId);
    const client = lookup({});
    expect(await refreshOpenComments(client, new Date())).toEqual({ checked: 0, removed: 0, edited: 0 });
    expect(client.getComments).not.toHaveBeenCalled();
  });

  it("drafts again instead of posting when the comment was edited after approval", async () => {
    const c = await youtubeComment("Where can I try it?");
    await approveReply(c.replyId);
    expect(await Link.countDocuments()).toBe(1);
    const edited: PostingAdapter = { name: "YouTube", postReply: vi.fn(async () => Promise.reject(new CommentEditedError("Actually, never mind"))) };

    expect(await postPending({ adapters: { youtube: edited } })).toMatchObject({ posted: 0, notPostable: 1 });
    expect((await Comment.findById(c.comment._id).lean())!).toMatchObject({ text: "Actually, never mind", status: "new" });
    // The approved reply was for the old words: gone, with its unused link.
    expect(await Reply.countDocuments({ commentId: c.comment._id })).toBe(0);
    expect(await Link.countDocuments()).toBe(0);
  });
});
