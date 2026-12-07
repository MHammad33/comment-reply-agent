import { describe, expect, it } from "vitest";
import { approveReply } from "@/lib/drafts";
import { listComments } from "@/lib/comments";
import { getReport } from "@/lib/report";
import { getClickStats } from "@/lib/clicks";
import { Click, Comment, Link, Post } from "@/models";
import { draftedComment, seedBrandAndPost, setupTestDb } from "./db";

setupTestDb();

// One sandbox post and one YouTube post, each with an approved reply and a click.
async function twoSources() {
  const { brand, post: sandbox } = await seedBrandAndPost();
  const youtube = await Post.create({
    brandId: brand._id,
    platform: "youtube",
    externalId: "aaaaaaaaaaa",
    title: "Real video",
    url: "https://www.youtube.com/watch?v=aaaaaaaaaaa",
    channelId: "UC_owner",
  });
  const s = await draftedComment(sandbox._id, { text: "sandbox comment" });
  const y = await draftedComment(youtube._id, { text: "youtube comment" });
  await Comment.updateOne({ _id: y.comment._id }, { platform: "youtube" });
  for (const c of [s, y]) await approveReply(c.replyId);
  // A human click on each post's tracked link.
  for (const [c, postId] of [[s, sandbox._id], [y, youtube._id]] as const) {
    const link = await Link.findOne({ commentId: c.comment._id }).lean();
    await Click.create({ linkId: link!._id, postId, label: "wants_to_buy", isBot: false, userAgent: "Mozilla/5.0" });
  }
  return { sandbox, youtube };
}

describe("Inbox and Report tabs", () => {
  it("lists only the chosen source's comments", async () => {
    await twoSources();
    expect((await listComments(new Date(), { platform: "youtube" })).map((c) => c.text)).toEqual(["youtube comment"]);
    expect((await listComments(new Date(), { platform: "fake" })).map((c) => c.text)).toEqual(["sandbox comment"]);
    expect(await listComments()).toHaveLength(2);
  });

  it("counts decisions and clicks per source", async () => {
    await twoSources();
    const later = new Date(Date.now() + 60_000);
    const yt = await getReport(later, { platform: "youtube" });
    expect(yt).toMatchObject({ clicks: 1, withoutEdits: 1 });
    expect((await getReport(later)).clicks).toBe(2);

    const ytClicks = await getClickStats({ platform: "youtube" });
    expect(ytClicks).toMatchObject({ humanClicks: 1, linksCreated: 1 });
    expect(ytClicks.byPost.map((p) => p.title)).toEqual(["Real video"]);
    expect((await getClickStats()).humanClicks).toBe(2);
  });
});
