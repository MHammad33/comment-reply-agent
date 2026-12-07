import { describe, expect, it } from "vitest";
import { assertCanDecide, assertCanDraft } from "@/lib/owner";
import { Comment } from "@/models";
import { draftedComment, seedBrandAndPost, setupTestDb } from "./db";

setupTestDb();

describe("owner lock", () => {
  it("stops a visitor from deciding a YouTube reply", async () => {
    const { post } = await seedBrandAndPost();
    const { replyId, comment } = await draftedComment(post._id);
    await Comment.updateOne({ _id: comment._id }, { platform: "youtube" });

    await expect(assertCanDecide(replyId, false)).rejects.toMatchObject({ status: 403 });
    await expect(assertCanDraft(String(comment._id), false)).rejects.toMatchObject({ status: 403 });
  });

  it("lets the owner decide a YouTube reply", async () => {
    const { post } = await seedBrandAndPost();
    const { replyId, comment } = await draftedComment(post._id);
    await Comment.updateOne({ _id: comment._id }, { platform: "youtube" });

    await expect(assertCanDecide(replyId, true)).resolves.toBeUndefined();
    await expect(assertCanDraft(String(comment._id), true)).resolves.toBeUndefined();
  });

  it("leaves sandbox replies open to every visitor", async () => {
    const { post } = await seedBrandAndPost();
    const { replyId, comment } = await draftedComment(post._id);

    await expect(assertCanDecide(replyId, false)).resolves.toBeUndefined();
    await expect(assertCanDraft(String(comment._id), false)).resolves.toBeUndefined();
  });

  it("lets unknown ids through, so the action answers 404 or 400", async () => {
    await expect(assertCanDecide("000000000000000000000000", false)).resolves.toBeUndefined();
    await expect(assertCanDecide("not-an-id", false)).resolves.toBeUndefined();
  });
});
