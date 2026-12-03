import { config } from "dotenv";
config({ path: ".env.local", quiet: true });

import mongoose from "mongoose";
import { connectDb } from "../src/lib/db";
import { Brand, Click, Comment, Link, Post, Reply } from "../src/models";

const BRAND = {
  name: "Brewline",
  voice:
    "Warm, short, coffee-nerd friendly. Plain English, no hype, max 2 sentences. " +
    "Apologize once for complaints and offer a fix. " +
    "Never promise refunds or discounts that are not in the post.",
  signOff: "- Brewline team",
  productUrl: "https://example.com/brewline/shop",
};

const posts = [
  {
    externalId: "fake-post-1",
    title: "Meet the Brewline Burr Grinder S2",
    url: "https://example.com/brewline/posts/burr-grinder-s2",
  },
  {
    externalId: "fake-post-2",
    title: "How to brew a perfect V60 in 3 minutes",
    url: "https://example.com/brewline/posts/v60-guide",
  },
  {
    externalId: "fake-post-3",
    title: "Holiday sale: 25% off pour-over kits",
    url: "https://example.com/brewline/posts/holiday-sale",
  },
];

// [postIndex, authorName, text]. Written by hand so Day 2 labeling has
// realistic material: roughly 8 each of question, complaint, wants_to_buy, spam.
const comments: [number, string, string][] = [
  // Grinder launch
  [0, "ayesha.brews", "Does the S2 handle espresso fine enough, or is it pour-over only?"],
  [0, "mike_t", "How loud is it compared to the S1? My kids wake up early."],
  [0, "coffeegeek88", "Where can I buy this? Not seeing it on your site yet."],
  [0, "sara.k", "My S1 burrs went dull after 6 months. Not paying for another one of these."],
  [0, "danielr", "Take my money. Is there a black version?"],
  [0, "free_followers_now", "Get 10k followers in 24 hours!!! DM me now"],
  [0, "hamza.codes", "What is the retention like? Coffee stuck in the chute was my S1 problem."],
  [0, "lina_m", "Ordered the S1 three weeks ago and it still hasn't shipped. No reply to my emails."],
  [0, "crypto_king_77", "I made $5,000 this week with this trading bot, link in bio"],
  [0, "omar.f", "Need two of these for our cafe. Do you do bulk pricing?"],
  [0, "jen.pours", "Is the S2 compatible with the S1 hopper?"],
  // V60 guide
  [1, "priya", "What water temperature do you use for light roasts?"],
  [1, "tom_h", "Followed this exactly and it came out sour. The 3 minute claim is misleading."],
  [1, "bilal.a", "Which kettle is that in the video? I want the same one."],
  [1, "giveaway_bot", "Congrats you won an iPhone 17!! Claim here: bit.ly/xx-claim"],
  [1, "nora.c", "Can I use this ratio for a Chemex too?"],
  [1, "kev", "The audio is out of sync for the whole second half. Really hard to follow."],
  [1, "zainab", "Love this. Is the V60 bundle with filters still available?"],
  [1, "followme_pls", "Check out my channel for daily coffee memes, sub 4 sub!!"],
  [1, "arjun.d", "How fine should the grind be if I don't have a Brewline grinder?"],
  [1, "megan_l", "Your filters tore twice on me with this method. Quality has dropped."],
  // Holiday sale
  [2, "fatima.r", "Does the 25% off apply to the gift bundles too?"],
  [2, "chris_b", "Just added the starter kit to my cart. Do you ship to Canada?"],
  [2, "usman", "I bought the kit last week at full price. Can I get the difference back?"],
  [2, "promo_deals_99", "Cheap Ray-Bans 90% off visit cheapshades dot biz"],
  [2, "hannah.w", "How long does the sale run? Payday is Friday."],
  [2, "ali_k", "Want to get this as a gift for my dad. Can you do gift wrapping?"],
  [2, "rachel", "Discount code didn't work at checkout. Tried three times."],
  [2, "seo_master", "Boost your website ranking fast, guaranteed page 1 on Google"],
  [2, "yusuf.m", "I'll take the pour-over kit and the grinder. Is there a combo price?"],
  [2, "emma_s", "Customer service told me the sale doesn't stack with my loyalty points. That's frustrating."],
  [2, "work_from_home", "Earn $500/day from home, no experience needed, message me"],
];

async function main() {
  await connectDb();

  // Resets the brand voice to the starter text.
  const brand = await Brand.findOneAndUpdate({ name: BRAND.name }, BRAND, {
    upsert: true,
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
