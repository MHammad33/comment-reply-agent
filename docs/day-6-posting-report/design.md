# Day 6: replies posted, sandbox post page, automatic import, value report, new look

> Status: Approved 2026-12-05 (open questions accepted with my defaults)

Checked against `PRODUCT.md`. This closes steps 1, 4 and 5 of the loop: comments arrive by themselves, approved replies get posted, and the value shows up in a report.

## Summary
Today an approved reply goes nowhere: it sits in our database. After Day 6:
- **Approving a reply posts it.** On the in-app **sandbox post page**, it shows up under the visitor's comment within seconds. On the owner's **YouTube** video, it's posted as a real reply.
- **YouTube comments arrive by themselves.** A scheduled job imports the watched videos every 5 minutes, then drafts and posts. No scripts.
- **A Report page shows the value:** replies sent, median time to reply, clicks from replies, and the share approved without edits.
- **A new look**, light by default, which the new screens use from the start. The existing pages get restyled as the last block of the day.

**Main tradeoff:** posting to YouTube needs a one-time owner login (OAuth). For the demo, that's a script run by the owner, not a "Connect YouTube" button in the app. The live app is public with no accounts, so a button would let any visitor connect a channel. A button needs accounts, which are out of v1.

## Context
- The loop stops at step 3. `decide()` in `src/lib/drafts.ts` sets the reply to approved or edited and fills in the tracked link, but nothing is posted.
- The only way to "be a customer" is the "Add a test comment" form on the review page, which is the reviewer's own screen. A recruiter can't play the customer and see the reply arrive where customers would see it.
- YouTube import works but runs only from a script (`npm run import:youtube`).
- `/dashboard` shows clicks only. It has no replies sent, no time to reply, and no edit rate, which are the numbers a buyer pays for.
- The UI is a plain dark list (issue #2). It reads like a spreadsheet, not a product.

## Proposed approach

### 1. Posting replies (`src/lib/posting/`)
**One adapter per platform**, behind one small interface:
```ts
interface PostingAdapter {
  // Posts the text as a reply to the comment. Returns the platform's id for the reply.
  postReply(comment: CommentDoc, text: string): Promise<{ platformReplyId: string; url: string | null }>;
}
```
- **`fake` (the sandbox):** nothing external. It returns `sandbox-<replyId>`. The sandbox page shows posted replies straight from our database.
- **`youtube`:** `comments.insert` with `snippet.parentId` (the comment's YouTube id) and `snippet.textOriginal`, using an access token from the owner's refresh token. It costs 50 quota units per reply.

**Posting state lives on the reply**, as a small sub-document following the drafting queue's pattern:
```
post: { state, attempts, nextAt, leaseUntil, error, platformReplyId, url, at }
state: "pending" | "posting" | "posted" | "failed" | "not_postable"
```
- **Approve or Save and approve** sets `post.state = "pending"` and `nextAt = now`, then `after()` runs `postPending({ preferId })`. The scheduled job also runs `postPending`.
- **Claiming** is one atomic `findOneAndUpdate`: `pending`, due, lease free → `posting` with a 2-minute lease. It's the same trick as the drafting queue, so two workers never post the same reply.
- **Success:** `posted`, with `at`, `platformReplyId` and `url`.
- **Retries happen only when the reply surely did not post:**

| Failure | Next | Card shows |
| --- | --- | --- |
| YouTube `quotaExceeded`, or 429 | retry after the quota resets (midnight Pacific) or after `retry-after` | "Waiting for YouTube's quota, posting at 09:00" |
| `invalid_grant` (token expired or revoked) | `failed` | "YouTube login expired. Run npm run youtube:connect, then Retry posting." |
| Comment deleted, or comments turned off | `failed` | "The comment is gone from YouTube." |
| Timeout, 5xx, or anything else | `failed`, **no automatic retry** | "Not sure it was posted. Check YouTube, then Retry posting." |

An ambiguous failure is never retried automatically: YouTube has no idempotency key, so a retry could post the reply twice in public. A person checks and clicks **Retry posting**.

**Only post where we're allowed to (key invariant).** The YouTube login can reply under any public video, including the James Hoffmann video imported on Day 4. So a YouTube reply is posted only if the video's channel is the connected channel (`Post.channelId === YOUTUBE_CHANNEL_ID`). Otherwise approval still works, `post.state` is `not_postable`, and the card says "Not posted: this video isn't on your connected channel." The import now saves `channelId` on the post. Posts imported before this have none, so they can't be posted to.

### 2. Sandbox post page (`/sandbox/[postId]`, public)
The demo's main stage. It looks like a social post, not like our app:
```
┌───────────────────────────────────────────────┐
│ SANDBOX · a demo post, not a real network      │
│ [ Brewline ]  Meet the Brewline Burr Grinder S2│
│ ┌───────────────────────────────────────────┐ │
│ │        (product card, no external image)   │ │
│ └───────────────────────────────────────────┘ │
│ Your name [_______]  Comment [______________]  │
│                                   [ Comment ]  │
│ ─────────────────────────────────────────────  │
│ chris_b · 3 min ago                            │
│ Just added the starter kit... ship to Canada?  │
│    └ Brewline · 1 min ago                      │
│      Yes, we ship to Canada... brew.ln/r/x7..  │
│ ayesha.brews · 5 min ago                       │
│ Does the S2 handle espresso?                   │
│    └ (no reply yet)                            │
└───────────────────────────────────────────────┘
```
- **Posts:** the three seeded posts (platform `fake`). `/sandbox` redirects to the grinder post and has small tabs for the other two. In the UI, `fake` is called **Sandbox**.
- **Comments and replies:** every comment on the post, newest first. Under each one, its reply once `post.state = posted`, with the tracked link clickable. A not-yet-answered comment shows nothing under it, as on a real platform.
- **Commenting:** reuses `createComment` and the `after()` drafting path from Day 5. The new comment shows in the inbox as Queued, then drafted.
- **Live updates:** reuses the comment feed and `router.refresh`, so the reply appears without a reload. A posted reply changes the comment's `updatedAt`, because posting touches the comment too.
- **Abuse guard:** at most 5 comments per visitor per 10 minutes. The visitor is identified by an HMAC of the IP from `x-forwarded-for` with `KEY_ENCRYPTION_SECRET`, so no raw IP is stored. A TTL collection holds the counts. Existing limits (80-character name, 1,000-character text) and the daily LLM cap stay.
- **The inbox's "Add a test comment" form** becomes a link: "Comment as a customer on the sandbox post", which opens in a new tab.

### 3. YouTube: connect, watch, import automatically
- **`npm run youtube:connect`** (owner only, run once): a loopback OAuth flow with a Desktop OAuth client and scope `youtube.force-ssl`. It prints the channel's name and writes `YOUTUBE_REFRESH_TOKEN` and `YOUTUBE_CHANNEL_ID` to `.env.local`. The token is never printed. On Cloud Run they become secrets (Day 7). The client id and secret come from `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET`.
- **Token lifetime:** while the Google app is in "Testing", refresh tokens expire after 7 days. That covers Dec 6–8. Rerun the script after that. Publishing the app needs Google's verification, which is out of scope.
- **Watched videos:** `YOUTUBE_WATCH_VIDEO_IDS`, a comma-separated env var set by the owner. It isn't a Settings field: the live app is public, and anyone could add videos and use up the quota.
- **`POST /api/jobs/tick` replaces `/api/jobs/draft`** (not deployed yet, so nothing breaks). Same secret header, same 60-second limit. In order:
  1. Import each watched video whose `lastImportedAt` is over 5 minutes old (about 2 quota units each).
  2. `postPending()`.
  3. `draftPending()` with the time that's left.
  4. Returns `{ imported, posted, drafted, ... }`.
  Cloud Scheduler calls it every minute (wired on Day 7).
- **`npm run worker`:** the local stand-in. It runs the same tick every 60 seconds, so the whole loop runs on a laptop without clicking anything. `npm run draft` stays as is.

### 4. Report (`/report`, replacing `/dashboard`)
Headline tiles for the **last 7 days**:

| Tile | Definition |
| --- | --- |
| Replies sent | replies with `post.state = posted` and `post.at` in the window |
| Median time to reply | median of `post.at` − comment `createdAt` (arrival in the inbox, as in the Day 5 inbox), over replies sent |
| Clicks from replies | human clicks on tracked links (bots excluded, as today) |
| Approved without edits | approved ÷ (approved + edited), over replies decided in the window |

Plus one line: "**N buyers answered**, median **X min**", which is the buyer slice of the same numbers. The existing click tables (by label, by post, newest links) stay below. `/dashboard` redirects to `/report`, and the nav says "Report". Numbers that can't be computed yet show "–" with a hint ("Approve a reply to see this").

No money estimate. The product page's $ math is illustrative, and showing it as a measured number would overclaim.

### 5. Visual direction (issue #2)
New screens use this from the start. Existing pages get restyled as the last block of the day, with no behaviour changes.
- **Theme:** light by default, following the system's dark mode. Neutral zinc surfaces, readable contrast (body text zinc-900, muted text zinc-600, not zinc-400 on dark), Geist (already loaded, but `body` overrides it with Arial today).
- **App shell:** a top bar with the product name, the brand chip "Brewline", nav (Inbox · Report · Settings · Sandbox ↗), and the Live dot.
- **Inbox cards:**
  - an author initial in a circle, the name, "12 min ago", and the post in muted text
  - the comment in normal weight
  - the draft in a tinted box with the "Why" line smaller underneath
  - one filled primary button (Approve), with the others as outline buttons
- **Labels in plain words with colors:** Buyer (emerald), Complaint (rose), Question (sky), Other (zinc), Spam (zinc outline). No `wants_to_buy` on screen.
- **Status chips:** shown only when something is happening or done: Queued, Drafting, Waiting, Needs attention, Posting, Posted, Not posted. A plain drafted card has none.
- **Small shared components** in `src/app/ui/`: `Badge`, `Button`, `Card`, `Avatar`, `TimeAgo`. No component library: Tailwind 4 is enough, and a library adds weight and a learning step for one day of work.

## Decisions
- **Sandbox = the seeded posts, not a new platform.** Seeded and visitor comments sit on the same posts, so the sandbox page is full on first visit. A new `sandbox` platform would mean renaming `fake` in about 24 places in code and tests, for no user-visible gain. The UI calls it Sandbox. Rejected: a separate empty sandbox post (a bare page doesn't demo well).
- **Posting state on the reply, posting after approval, `after()` plus the job.** Same shape as drafting, so it's easy to reason about and test. Rejected: posting inside the approve request. A slow YouTube call would block the click, and a failure would leave the approval half done.
- **No automatic retry on ambiguous failures.** A duplicate public reply is worse than a person clicking Retry once.
- **Post only to the connected channel's own videos.** It prevents real replies to strangers' videos. It's checked in code, not just in docs.
- **OAuth by owner script, token in env.** There's no public connect button and no token in the database. Rejected: an in-app OAuth route (needs accounts), and storing the refresh token encrypted in Mongo (more code, and the same secret lives in Secret Manager on Day 7 anyway).
- **One tick endpoint.** Import, post, then draft run in that order every minute from one Cloud Scheduler job and one secret.
- **Report counts from arrival in the inbox.** The same start time as the inbox's "waiting", and honest about what the team controls.

## Requirements
- R1: Approving or editing a reply on a sandbox comment shows it under that comment on `/sandbox/...` within about 3 seconds, with the tracked link clickable, and no reload.
- R2: Approving a reply on a YouTube comment on the connected channel's video posts it to YouTube once, and the card links to it. On any other channel's video, nothing is posted and the card says why.
- R3: A reply is posted at most once, even with parallel workers, a retried request, or a double click.
- R4: Quota and rate limits retry by themselves. Ambiguous failures stop and show "Retry posting".
- R5: With `npm run worker` (locally) or the tick job (deployed), a new comment on a watched YouTube video is imported, drafted and shows in the inbox within about 6 minutes, with no clicks.
- R6: The Report shows the four tiles and the buyer line from real data. They match a hand count on seeded data in a test.
- R7: A visitor can't post more than 5 sandbox comments in 10 minutes. The 6th gets a plain 429.
- R8: No page shows raw label ids (`wants_to_buy`). Text passes WCAG AA contrast in light mode.

## Invariants
- A YouTube reply is never posted to a video whose channel isn't `YOUTUBE_CHANNEL_ID`.
- A reply is posted only after a person approves it. There's still no automatic replying.
- Secrets (refresh token, client secret, job secret) are never logged, printed or sent to the browser.
- Approving, editing and rejecting behave exactly as today. Posting is a step after them.

## Error behavior
- **No YouTube connection configured:** YouTube replies become `not_postable` with "YouTube isn't connected. Run npm run youtube:connect." The sandbox works without it.
- **The tick endpoint** runs each step in its own try. An import failure (for example quota) is logged and doesn't stop posting or drafting.
- **Sandbox page with a bad post id:** a 404 page with a link to `/sandbox`.

## Test strategy
- **Unit:** the posting failure mapping table; the channel-ownership guard; report math (median, windows, without-edits share, buyer slice); the HMAC rate-limit key; label display names.
- **Integration (real Mongo, fake adapters):**
  - approve leads to posted
  - parallel `postPending` posts once
  - quota leads to a retry later
  - an ambiguous failure leads to failed, then Retry posts
  - a not-owned video leads to `not_postable`
  - the tick runs import, then post, then draft, in that order
  - the sandbox comment limit returns 429 on the 6th
  - Report numbers match a hand count on seeded data
- **YouTube adapter** against a stubbed `fetch`: request shape (`parentId`, `textOriginal`, bearer token), and the error codes mapped to the table.
- **Browser:** comment on the sandbox page, then see it Queued and drafted in the inbox, approve, see the reply appear on the sandbox page without a reload, click the link, and see the Report count the click. Screenshots of the inbox, sandbox page and Report in light and dark.
- **Real YouTube (needs your channel):** connect, comment on your video from a second account, then watch `npm run worker` import and draft it. Approve it and see the reply on YouTube. Try to approve a reply on the Hoffmann video, and see that it isn't posted.

## Build order and PRs
1. **PR C: sandbox, posting, report.** UI kit and app shell first (so the new pages use it), then posting with the sandbox adapter, the sandbox page, the rate limit, and the Report. This alone completes the loop for the live demo.
2. **PR D: YouTube posting and automatic import.** The connect script, the YouTube adapter with the ownership guard, `/api/jobs/tick`, and `npm run worker`.
3. **PR E: restyle the inbox and Settings** in the new look. No behaviour changes.

**If the day runs short,** PR D moves to Dec 7 morning. It only matters for the walkthrough video, and the live demo runs on the sandbox.

## Out of scope
- Accounts and a public "Connect YouTube" button.
- Publishing the Google OAuth app (verification).
- Editing or deleting a reply after it's posted.
- Instagram and TikTok.
- Sales attribution.
- Money estimates in the report.
- **Settings stay public on the live demo.** Anyone can change the voice and facts. Locking them down on the deploy is a Day 7 decision (open question 3).

## Open questions
1. **Your YouTube channel (blocks PR D only).** Can you create a channel today, upload one short video (any coffee clip is fine), and have a second Google account or a friend leave a few comments? You'll also need an OAuth client of type Desktop in the same Google Cloud project as the API key, with yourself added as a test user. I'll give exact steps when PR D starts. Default: if it isn't ready, PR D moves to Dec 7 morning.
2. **Sandbox shows seeded comments too.** Default: yes, so the page is never empty. Visitor comments mix in, newest first.
3. **Lock Settings on the live demo?** Not blocking today. Default: decide in the Day 7 deploy design. One option is a read-only Settings page when `DEMO_MODE=1`.
