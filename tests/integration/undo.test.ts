import { describe, expect, it } from "vitest";
import { approveReply, editReply, undoDecision } from "@/lib/drafts";
import { listComments } from "@/lib/comments";
import { buildInbox } from "@/lib/inbox";
import { postPending, UNDO_MS } from "@/lib/posting/queue";
import { Comment, Reply } from "@/models";
import { draftedComment, seedBrandAndPost, setupTestDb } from "./db";

setupTestDb();

describe("undo after approve", () => {
  it("waits out the undo window before posting", async () => {
    const { post } = await seedBrandAndPost();
    const { replyId } = await draftedComment(post._id);
    await approveReply(replyId, UNDO_MS);

    expect(await postPending()).toMatchObject({ posted: 0 });
    const later = () => new Date(Date.now() + UNDO_MS + 1000);
    expect(await postPending({ now: later })).toMatchObject({ posted: 1 });
  });

  it("puts the reply back to draft, and the queue never posts it", async () => {
    const { post } = await seedBrandAndPost();
    const { replyId, comment } = await draftedComment(post._id);
    await approveReply(replyId, UNDO_MS);
    expect(await undoDecision(replyId)).toMatchObject({ status: "draft" });

    expect(await Reply.findById(replyId).lean()).toMatchObject({ status: "draft", finalText: null, post: null, decidedAt: null });
    expect((await Comment.findById(comment._id).lean())!.status).toBe("drafted");
    expect(await postPending({ now: () => new Date(Date.now() + UNDO_MS + 1000) })).toMatchObject({ posted: 0 });

    // It can be approved again.
    await approveReply(replyId);
    expect(await postPending()).toMatchObject({ posted: 1 });
  });

  it("undoes an edit too", async () => {
    const { post } = await seedBrandAndPost();
    const { replyId } = await draftedComment(post._id);
    await editReply(replyId, "Here you go: {{link}}", UNDO_MS);
    expect(await undoDecision(replyId)).toMatchObject({ status: "draft" });
  });

  it("is too late once posting has started", async () => {
    const { post } = await seedBrandAndPost();
    const { replyId } = await draftedComment(post._id);
    await approveReply(replyId);
    await postPending();
    await expect(undoDecision(replyId)).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/^Too late to undo/) });
    expect((await Reply.findById(replyId).lean())!.status).toBe("approved");
  });

  it("refuses a reply that is not approved", async () => {
    const { post } = await seedBrandAndPost();
    const { replyId } = await draftedComment(post._id);
    await expect(undoDecision(replyId)).rejects.toMatchObject({ status: 409 });
  });

  it("keeps the card in its section during the window, then moves it to Done", async () => {
    const { post } = await seedBrandAndPost();
    const { replyId, comment } = await draftedComment(post._id);
    await approveReply(replyId, UNDO_MS);

    const items = await listComments();
    const now = new Date();
    const { sections, summary } = buildInbox(items, now);
    expect(sections.find((s) => s.id === "buyers")!.items.map((c) => c.id)).toEqual([String(comment._id)]);
    expect(summary.buyers).toBe(0); // not waiting any more

    const after = buildInbox(items, new Date(now.getTime() + UNDO_MS + 1000)).sections;
    expect(after.map((s) => s.id)).toEqual(["done"]);
  });
});
