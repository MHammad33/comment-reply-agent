import { describe, expect, it } from "vitest";
import { approveReply, editReply, processComment, rejectReply } from "@/lib/drafts";
import { resolveLlmConfig } from "@/lib/ai/config";
import { listComments } from "@/lib/comments";
import { Brand, Comment, Link, Reply } from "@/models";
import { draftedComment, seedBrandAndPost, setupTestDb } from "./db";

setupTestDb();

const SHORT = /http:\/\/localhost:3000\/r\/[A-Za-z0-9]{8}/g;

describe("processComment (fake provider)", () => {
  it("labels the comment and creates one reply, regenerating in place", async () => {
    const { post } = await seedBrandAndPost();
    const c = await Comment.create({
      postId: post._id, platform: "fake", externalId: "x1", authorName: "a", text: "Take my money!", publishedAt: new Date(),
    });
    const config = resolveLlmConfig(null);

    const first = await processComment(String(c._id), config);
    expect(first.label).toBe("wants_to_buy");
    await processComment(String(c._id), config);

    expect(await Reply.countDocuments({ commentId: c._id })).toBe(1);
    expect(await Comment.findById(c._id).lean()).toMatchObject({ status: "drafted", label: "wants_to_buy", lastError: null });
  });

  it("stores other on the comment, with a thank-you and no tracked link", async () => {
    const { post } = await seedBrandAndPost();
    const c = await Comment.create({
      postId: post._id, platform: "fake", externalId: "o1", authorName: "a",
      text: "Thanks for the video, great channel.", publishedAt: new Date(),
    });

    const r = await processComment(String(c._id), resolveLlmConfig(null));

    expect(r.label).toBe("other");
    expect(await Comment.findById(c._id).lean()).toMatchObject({ status: "drafted", label: "other" });
    const reply = await Reply.findOne({ commentId: c._id }).lean();
    expect(reply!.draftText).toBe("[fake] Thank you, glad you enjoyed it! - Brewline team");
    await approveReply(String(reply!._id));
    expect(await Link.countDocuments()).toBe(0);
  });

  it("saves risk flags on the draft, shows them in the list, and still lets a person approve", async () => {
    const { post } = await seedBrandAndPost();
    const make = (externalId: string, text: string) =>
      Comment.create({ postId: post._id, platform: "fake", externalId, authorName: "a", text, publishedAt: new Date() });
    const complaint = await make("f1", "My order hasn't shipped and no reply to emails");
    const praise = await make("f2", "Thanks for the video, great channel.");
    const config = resolveLlmConfig(null);

    // Fake complaint reply: "... we will make it right."
    expect((await processComment(String(complaint._id), config)).flags).toEqual(["promise"]);
    expect((await processComment(String(praise._id), config)).flags).toEqual([]);
    const listed = await listComments();
    expect(listed.find((c) => c.id === String(complaint._id))!.reply!.flags).toEqual(["promise"]);
    expect(listed.find((c) => c.id === String(praise._id))!.reply!.flags).toEqual([]);

    const reply = await Reply.findOne({ commentId: complaint._id }).lean();
    await approveReply(String(reply!._id));
    expect(await Reply.findById(reply!._id).lean()).toMatchObject({ status: "approved", flags: ["promise"] });
  });

  it("never flags the brand's own sign-off", async () => {
    const { post, brand } = await seedBrandAndPost();
    await Brand.updateOne({ _id: brand._id }, { signOff: "- We ship joy, the Brewline team" });
    const c = await Comment.create({
      postId: post._id, platform: "fake", externalId: "f3", authorName: "a", text: "Loved this video", publishedAt: new Date(),
    });
    const r = await processComment(String(c._id), resolveLlmConfig(null));
    expect(r.draftText).toMatch(/We ship joy/);
    expect(r.flags).toEqual([]);
  });

  it("ends every drafted reply with the brand sign-off exactly once, and spam with none", async () => {
    const { post } = await seedBrandAndPost();
    const make = (externalId: string, text: string) =>
      Comment.create({ postId: post._id, platform: "fake", externalId, authorName: "a", text, publishedAt: new Date() });
    const buyer = await make("s1", "Where can I buy this?");
    const spam = await make("s2", "Get 10k followers, DM me");
    const config = resolveLlmConfig(null);

    await processComment(String(buyer._id), config);
    await processComment(String(buyer._id), config); // regenerate: still once
    await processComment(String(spam._id), config);

    const draft = (await Reply.findOne({ commentId: buyer._id }).lean())!.draftText!;
    expect(draft.endsWith(" - Brewline team")).toBe(true);
    expect(draft.match(/Brewline team/g)).toHaveLength(1);
    expect((await Reply.findOne({ commentId: spam._id }).lean())!.draftText).toBeNull();
  });

  it("refuses to redraft a decided comment (409)", async () => {
    const { post } = await seedBrandAndPost();
    const { commentId, replyId } = await draftedComment(post._id);
    await rejectReply(replyId);
    await expect(processComment(commentId, resolveLlmConfig(null))).rejects.toMatchObject({ status: 409 });
  });
});

describe("approve, edit, reject", () => {
  it("approve swaps {{link}} for one tracked link", async () => {
    const { post } = await seedBrandAndPost();
    const { replyId, commentId } = await draftedComment(post._id);

    const r = await approveReply(replyId);
    expect(r.status).toBe("approved");
    expect(r.finalText).toMatch(SHORT);
    expect(r.finalText).not.toContain("{{link}}");

    const links = await Link.find().lean();
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ targetUrl: "https://example.com/shop", label: "wants_to_buy" });
    expect(String(links[0].postId)).toBe(String(post._id));
    expect(r.finalText).toContain(`/r/${links[0].slug}`);
    expect((await Comment.findById(commentId).lean())?.status).toBe("approved");
  });

  it("approving twice gives 409 and still one link", async () => {
    const { post } = await seedBrandAndPost();
    const { replyId } = await draftedComment(post._id);
    await approveReply(replyId);
    await expect(approveReply(replyId)).rejects.toMatchObject({ status: 409 });
    expect(await Link.countDocuments()).toBe(1);
  });

  it("two parallel approvals: one wins, one 409, one link", async () => {
    const { post } = await seedBrandAndPost();
    const { replyId } = await draftedComment(post._id);
    const results = await Promise.allSettled([approveReply(replyId), approveReply(replyId)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ status: 409 });
    expect(await Link.countDocuments()).toBe(1);
  });

  it("edit with two placeholders uses the same link twice", async () => {
    const { post } = await seedBrandAndPost();
    const { replyId } = await draftedComment(post._id);
    const r = await editReply(replyId, "Here: {{link}} (again: {{link}})");
    const urls = r.finalText!.match(SHORT)!;
    expect(urls).toHaveLength(2);
    expect(urls[0]).toBe(urls[1]);
    expect(r.status).toBe("edited");
    expect(await Link.countDocuments()).toBe(1);
  });

  it("creates no link when the text has no placeholder", async () => {
    const { post } = await seedBrandAndPost();
    const a = await draftedComment(post._id, { label: "question", draftText: "Thanks, we will confirm soon." });
    const b = await draftedComment(post._id);
    await approveReply(a.replyId);
    await editReply(b.replyId, "Our team will DM you the link.");
    expect(await Link.countDocuments()).toBe(0);
  });

  it("refuses a link when no product URL is set, and leaves the reply in draft", async () => {
    const { post } = await seedBrandAndPost({ productUrl: "" });
    const { replyId } = await draftedComment(post._id);
    await expect(approveReply(replyId)).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/product URL/) });
    expect(await Link.countDocuments()).toBe(0);
    expect((await Reply.findById(replyId).lean())?.status).toBe("draft");
  });

  it("uses the product URL at approval time for later links only", async () => {
    const { brand, post } = await seedBrandAndPost();
    const a = await draftedComment(post._id);
    const b = await draftedComment(post._id);
    await approveReply(a.replyId);
    await Brand.updateOne({ _id: brand._id }, { productUrl: "https://example.com/new-shop" });
    await approveReply(b.replyId);
    const targets = (await Link.find().sort({ createdAt: 1 }).lean()).map((l) => l.targetUrl);
    expect(targets).toEqual(["https://example.com/shop", "https://example.com/new-shop"]);
  });

  it("checks length after the link swap, before creating the link", async () => {
    const { post } = await seedBrandAndPost();
    const { replyId } = await draftedComment(post._id);
    await expect(editReply(replyId, `${"a".repeat(980)} {{link}}`)).rejects.toMatchObject({ status: 400 });
    expect(await Link.countDocuments()).toBe(0);
  });

  it("rejects empty and over-long edits", async () => {
    const { post } = await seedBrandAndPost();
    const { replyId } = await draftedComment(post._id);
    await expect(editReply(replyId, "   ")).rejects.toMatchObject({ status: 400 });
    await expect(editReply(replyId, "a".repeat(1001))).rejects.toMatchObject({ status: 400 });
  });

  it("reject stores no final text and blocks later approval", async () => {
    const { post } = await seedBrandAndPost();
    const { replyId, commentId } = await draftedComment(post._id);
    expect(await rejectReply(replyId)).toMatchObject({ status: "rejected", finalText: null });
    await expect(approveReply(replyId)).rejects.toMatchObject({ status: 409 });
    expect((await Comment.findById(commentId).lean())?.status).toBe("rejected");
  });

  it("cannot approve a spam reply with no suggested text", async () => {
    const { post } = await seedBrandAndPost();
    const { replyId } = await draftedComment(post._id, { label: "spam", draftText: null });
    await expect(approveReply(replyId)).rejects.toMatchObject({ status: 409 });
  });

  it("returns 404 for unknown and malformed ids", async () => {
    await seedBrandAndPost();
    await expect(approveReply("6b115f4661ca9790941d0000")).rejects.toMatchObject({ status: 404 });
    await expect(approveReply("nope")).rejects.toMatchObject({ status: 404 });
  });
});

describe("thin drafts in the inbox", () => {
  it("marks a draft that is only a link and the brand sign-off, and only while it is a draft", async () => {
    const { post } = await seedBrandAndPost();
    const bare = await draftedComment(post._id, { draftText: "{{link}} - Brewline team" });
    const good = await draftedComment(post._id); // "Get it here: {{link}} - Brewline team"

    const byId = async () => new Map((await listComments()).map((c) => [c.id, c.reply]));
    let replies = await byId();
    expect(replies.get(String(bare.comment._id))!.thin).toBe("link_only");
    expect(replies.get(String(good.comment._id))!.thin).toBeNull();

    // Once a person decides, the flag is gone.
    await editReply(bare.replyId, "Here it is, ships in 2 days: {{link}}");
    replies = await byId();
    expect(replies.get(String(bare.comment._id))!.thin).toBeNull();
  });
});
