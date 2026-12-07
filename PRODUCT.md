# Product: Comment Reply Agent

An AI inbox that answers a brand's social comments for them, with a person approving every reply.

**One line:** Never miss a buyer in your comments, and see what your replies earned.

Every design is checked against this page. If a feature does not serve the loop below, it waits.

## Who it's for
- **Buyer:** the head of e-commerce or marketing at an online consumer brand (coffee gear, beauty, fashion) that posts video regularly.
- **Daily user:** their community manager, who works through the inbox.
- **Later:** agencies that run several brands.

Demo brand: **Comment Reply Agent** itself. The agent answers comments about the agent, on the sandbox post and on the walkthrough video on YouTube.

## The problem
Comment sections are full of buyers ("where can I get this?", "do you ship to Canada?"). Nobody answers them fast, so sales are lost. Complaints sit unanswered in public. The people who do answer spend hours typing the same replies.

## How it works: one loop
```
1. Comment arrives       pulled in by itself from the platform
2. Sorted and drafted    label (buyer, complaint, question, spam) + a reply in
                         the brand's voice, using only the brand's facts
3. Human approves        approve, edit or reject; risky claims flagged
4. Reply posted          appears under the comment on the platform,
                         with a tracked link for buyers
5. Value measured        speed, clicks, drafts approved without edits
```

## v1 scope (due Mon Dec 7, 2026)
| Part | What it does | Status on Dec 4 |
| --- | --- | --- |
| **Inbox** | Buyers first, then complaints, then questions. Spam hidden. A line like "3 buyers waiting, oldest 12 min". Live updates. | Live updates done. Priority order to build. |
| **Drafts** | Label and reply in seconds, in the brand voice, with the exact sign-off. Failed drafts retry by themselves, and each comment shows a clear state. | Drafting done. Reliability to build. |
| **Trust** | Brand facts (shipping, refunds, products, offers). The AI may only state those. Risky claims are flagged. A human approves every reply. | Approval done. Facts and flags to build. |
| **Platforms** | One adapter per platform: pull comments, post a reply. | YouTube read done. Sandbox post page and YouTube posting to build. |
| **Links** | Buyer replies get a tracked short link. Bots are not counted. | Done |
| **Value report** | Replies sent, median time to reply, clicks from replies, share approved without edits. | Clicks done. The rest to build. |
| **Settings** | Brand voice, sign-off, facts, AI provider and key. | Voice and key done. Facts to build. |

## The demo
- **Sandbox post** (inside the app, clearly labeled as a sandbox): anyone comments as a customer, approves the draft in the inbox, sees the reply appear under their comment, clicks the link, and watches the report change. No sign-up and no outside service.
- **YouTube** (the owner's own channel and video): real comments are imported and real replies are posted back. Shown in the walkthrough video.

## Not in v1, and how it would be built
- **Accounts and several brands:** a login, and a brand id on every record and query.
- **Instagram and TikTok:** new platform adapters on Meta's Graph API and TikTok's API, once their app reviews pass.
- **Sales, not only clicks:** a Shopify connection that matches orders to tracked links.
- **Fully automatic replies:** only for safe categories, and only after the approved-without-edits rate proves it.

## How we know it works
- **Median time to reply** goes from hours to minutes. This is the value.
- **Approved without edits** stays above about 70% (our target). This is the trust, and the reason brands keep paying.
- **Clicks from replies** show up in the report. This is the proof.

## Business model (assumption)
A monthly price by comment volume, for example $99 a month for a small brand. The value report is how the buyer justifies paying again.

Illustrative math, not measured: 600 comments a week, about 5% from buyers, a third of them lost to slow replies, and a $60 average order come to about $2,400 a month left in the comments. Winning back 2 sales a week is about $480 a month, roughly 5 times the price.
