import { config } from "dotenv";
config({ path: ".env.local", quiet: true });

import mongoose from "mongoose";
import { connectDb } from "../src/lib/db";
import { Brand, Click, Comment, Link, Post, Reply } from "../src/models";

const BRAND = {
  name: "Comment Reply Agent",
  voice:
    "Friendly, plain and short, like the developer answering questions about their own tool. Max 2 sentences. " +
    "Be honest about what is built and what is not. Thank people for bug reports and say it will be looked at. " +
    "Never promise features, dates or prices that are not in the brand facts.",
  // The product answering comments about itself. Some seeded questions are answered here, some on
  // purpose are not (Urdu replies, team seats, a Shopify date), so drafts must say the team will check.
  facts: [
    "Comment Reply Agent is an AI inbox for a brand's social comments. It labels each comment (buyer, complaint, question, spam, other) and drafts a reply in the brand's voice.",
    "The labels come from the AI reading each comment, in one call that also writes the draft. There are no keyword rules in the live app.",
    "Spam is never deleted. It gets no draft and waits in a closed Spam section of the inbox.",
    "A person approves, edits or rejects every reply before it posts. Nothing is posted without approval. There is a 10 second undo after approving.",
    "Platforms: YouTube works today. It imports comments from the brand's own videos and posts approved replies. Instagram and TikTok are planned, not built.",
    "The AI only states facts the brand wrote in Settings. Drafts that mention prices, refunds, shipping or discounts get a warning to check before approving.",
    "Buyer replies get a tracked short link. The Report counts human clicks (link-preview bots are left out), replies sent, median time to reply and the share approved without edits.",
    "AI providers: Google Gemini, Groq or OpenAI. A visitor can add their own API key in Settings. The key is encrypted in a browser cookie and never stored on the server.",
    "The live demo is free to try with no sign-up. Comment on the sandbox post as a customer, approve the draft in the inbox, and watch the reply appear.",
    "It is a demo project, not a paid product yet. There is no pricing and no accounts.",
    "Sales tracking through Shopify is an idea for later, not built.",
  ].join("\n"),
  signOff: "- Comment Reply Agent",
  productUrl: "https://comment-reply-agent.vercel.app",
};

const posts = [
  {
    externalId: "fake-post-1",
    title: "Meet Comment Reply Agent: AI drafts, you approve",
    url: "https://comment-reply-agent.vercel.app/sandbox",
  },
  {
    externalId: "fake-post-2",
    title: "Buyers first: how the inbox sorts your comments",
    url: "https://comment-reply-agent.vercel.app/sandbox",
  },
  {
    externalId: "fake-post-3",
    title: "Now replying on YouTube",
    url: "https://comment-reply-agent.vercel.app/sandbox",
  },
];

// [postIndex, authorName, text]. A small hand-written set, one or two per
// label, so the sandbox shows every kind of comment and a visitor's own
// comment still stands out. Real comments come from YouTube.
const comments: [number, string, string][] = [
  [0, "growth.sara", "Where can I try this? I run comments for three beauty brands."],
  [0, "ayesha.social", "Does it post replies on its own, or do I have to approve each one?"],
  [0, "lina_m", "It labeled a real customer question as spam. Not great when that's a sale."],
  [0, "free_followers_now", "Get 10k followers in 24 hours!!! DM me now"],
  [1, "bilal.a", "I want the same setup for our shop. How do I get access?"],
  [1, "kev", "The inbox didn't update until I refreshed the page. Live updates seem broken."],
  [2, "fatima.r", "Does it work with Instagram yet, or only YouTube?"],
  [2, "noor.makes", "Clean design. Nicely done."],
];

async function main() {
  await connectDb();

  // Resets the one brand to the starter text, in place, so imported YouTube
  // posts keep their brandId. The oldest brand is the one the app reads.
  const brand = await Brand.findOneAndUpdate({}, BRAND, {
    upsert: true,
    sort: { createdAt: 1 },
    returnDocument: "after",
  });

  // Only remove fake data, so real YouTube imports (Day 4) survive a re-seed.
  const fakeCommentIds = await Comment.find({ platform: "fake" }).distinct("_id");
  const fakeLinkIds = await Link.find({ commentId: { $in: fakeCommentIds } }).distinct("_id");
  await Click.deleteMany({ linkId: { $in: fakeLinkIds } });
  await Link.deleteMany({ _id: { $in: fakeLinkIds } });
  await Reply.deleteMany({ commentId: { $in: fakeCommentIds } });
  const removedComments = await Comment.deleteMany({ platform: "fake" });
  const removedPosts = await Post.deleteMany({ platform: "fake" });

  const insertedPosts = await Post.insertMany(
    posts.map((p) => ({ ...p, brandId: brand._id, platform: "fake" })),
  );

  const now = Date.now();
  const insertedComments = await Comment.insertMany(
    comments.map(([postIndex, authorName, text], i) => ({
      postId: insertedPosts[postIndex]._id,
      platform: "fake",
      externalId: `fake-comment-${i + 1}`,
      authorName,
      text,
      // Spread comments over the last few days, newest last in the array.
      publishedAt: new Date(now - (comments.length - i) * 2 * 60 * 60 * 1000),
    })),
  );

  console.log(
    `Removed ${removedPosts.deletedCount} posts and ${removedComments.deletedCount} comments. ` +
      `Inserted ${insertedPosts.length} posts and ${insertedComments.length} comments for ${BRAND.name}.`,
  );
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
