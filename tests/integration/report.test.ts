import { describe, expect, it } from "vitest";
import { approveReply, editReply, rejectReply } from "@/lib/drafts";
import { postPending } from "@/lib/posting/queue";
import { getReport } from "@/lib/report";
import { Click, Comment, Link, Reply } from "@/models";
import { draftedComment, seedBrandAndPost, setupTestDb } from "./db";

setupTestDb();

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

describe("Report (last 7 days)", () => {
  it("matches a hand count", async () => {
    const { post } = await seedBrandAndPost();
    // A few minutes ahead, so the real approvals below fall before it.
    const now = new Date(Date.now() + 5 * MIN);
    const at = (msAgo: number) => new Date(now.getTime() - msAgo);

    // Arrived 30, 20 and 10 min ago; posted now -> waits 30, 20, 10 min.
    const buyerA = await draftedComment(post._id, { label: "wants_to_buy" });
    const buyerB = await draftedComment(post._id, { label: "wants_to_buy" });
    const question = await draftedComment(post._id, { label: "question", draftText: "Yes, it does. - Brewline team" });
    const rejected = await draftedComment(post._id, { label: "complaint" });
    const notPosted = await draftedComment(post._id, { label: "wants_to_buy" });
    for (const [c, ago] of [[buyerA, 30], [buyerB, 20], [question, 10]] as const) {
      await Comment.collection.updateOne({ _id: c.comment._id }, { $set: { createdAt: at(ago * MIN) } });
    }

    await approveReply(buyerA.replyId);
    await editReply(buyerB.replyId, "Here you go: {{link}}");
    await approveReply(question.replyId);
    await rejectReply(rejected.replyId);
    await approveReply(notPosted.replyId);
    // Everything but notPosted is posted now.
    await Reply.updateOne({ _id: notPosted.replyId }, { $set: { "post.state": "failed" } });
    await postPending({ now: () => now });

    // An old reply: decided and posted 8 days ago. Outside the window.
    const old = await draftedComment(post._id, { label: "wants_to_buy" });
    await approveReply(old.replyId);
    await Reply.updateOne(
      { _id: old.replyId },
      { $set: { decidedAt: at(8 * DAY), "post.state": "posted", "post.at": at(8 * DAY) } },
    );

    // Clicks: 3 people in the window, 1 bot, 1 person 8 days ago.
    const link = (await Link.findOne().lean())!;
    const click = (isBot: boolean, createdAt: Date) =>
      Click.collection.insertOne({ linkId: link._id, postId: post._id, label: "wants_to_buy", isBot, userAgent: null, createdAt, updatedAt: createdAt });
    await Promise.all([click(false, at(MIN)), click(false, at(DAY)), click(false, at(6 * DAY)), click(true, at(MIN)), click(false, at(8 * DAY))]);

    expect(await getReport(now)).toEqual({
      repliesSent: 3,
      medianReplyMs: 20 * MIN,
      clicks: 3,
      // Approved: buyerA, question, notPosted. Edited: buyerB. Rejected and old ones do not count.
      withoutEdits: 0.75,
      buyersAnswered: 2,
      medianBuyerReplyMs: 25 * MIN,
    });
  });

  it("is empty with no activity", async () => {
    await seedBrandAndPost();
    expect(await getReport()).toMatchObject({ repliesSent: 0, medianReplyMs: null, withoutEdits: null, buyersAnswered: 0 });
  });

  it("falls back to updatedAt for replies decided before decidedAt existed", async () => {
    const { post } = await seedBrandAndPost();
    const c = await draftedComment(post._id);
    await editReply(c.replyId, "Edited.");
    await Reply.collection.updateOne({ _id: c.reply._id }, { $unset: { decidedAt: "" } });
    expect((await getReport()).withoutEdits).toBe(0);
  });
});
