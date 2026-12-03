# Day 3: live feed, new comments, tracked links, click dashboard

> Status: Approved 2026-12-03 (open questions accepted with my defaults)

Issue: #7. Branch: `feat/7-day3-live-links`.

**Done when: a new comment appears without refresh, and clicking a tracked link adds a click on the dashboard.**

## Summary
Four pieces:
1. **Live feed.** The review page holds one Server-Sent Events (SSE) connection. When a comment is created or changes (for example the draft script finishes one), the page updates without a reload.
2. **New comments.** A small "Add a test comment" form and `npm run simulate` insert fake comments. Each new comment is drafted in the background, so the feed shows it arrive as `new`, then turn `drafted`.
3. **Tracked links.** When a reviewer approves or edits a reply that contains `{{link}}`, the server creates a short link (`/r/<slug>`) to the brand's product URL and puts it in the final text.
4. **Click dashboard.** `/r/<slug>` records a click and redirects. `/dashboard` shows clicks by label and by post.

Main tradeoffs:
- The SSE route **polls MongoDB every 2 seconds** instead of using change streams. It works on local single-node Mongo, on Atlas and on several Cloud Run instances with no extra setup. It costs up to 2 s of delay and one small indexed query per open tab every 2 s.
- Links are created **on approval, not at draft time**. No orphan links for rejected drafts, but a draft shows a `{{link}}` marker until a human approves it.

## Context
- The home page renders the comment list on each request. New data only shows after a manual reload.
- Day 2 `wants_to_buy` drafts end with the `{{link}}` placeholder (`LINK_PLACEHOLDER` in `src/lib/ai/schema.ts`). Approving today stores the placeholder as-is.
- `links` and `clicks` collections exist as schemas only. Clicks already copy `postId` and `label` so the dashboard needs no joins (Day 1).
- `brands.productUrl` exists and the seed sets it (`https://example.com/brewline/shop`), but Settings cannot edit it.
- Comments only come from the seed. YouTube import is Day 4.

## Proposed approach

### 1. Live feed (SSE)
- `GET /api/comments/stream` returns `text/event-stream` from a Route Handler using a `ReadableStream` (the pattern in the Next.js 16 streaming guide).
- Every 2 s the handler reads comments with `updatedAt` at or after `cursor - 5 s`, oldest first, paged by `(updatedAt, _id)`. New index on `comments.updatedAt`.
- **Lookback (added after review):** `updatedAt` is stamped by the writing process before its write lands, so with several writers a change stamped earlier can become visible after a later one was sent. The 5 s lookback catches those. The stream remembers which `(id, updatedAt)` pairs it already sent in that window and skips them.
- Each changed comment is sent as one event: `event: comment`, `id: <updatedAt ISO>`, `data: { id, status, label }`.
- **Cursor:** the newest `updatedAt` sent, as the event id. Starts at "now" when the stream opens. On reconnect, the browser's `EventSource` sends `Last-Event-ID` and the handler resumes from it, so nothing is missed in between. The id is clamped to at most 10 minutes ago and never in the future, so a client cannot make the server replay the whole collection. A reconnect may resend a few changes from the last 5 s, which only causes an extra refresh.
- **Heartbeat:** a `: ping` comment every 15 s so proxies do not close an idle connection.
- **Max lifetime:** the server ends the stream after 4 minutes. `EventSource` reconnects on its own with `Last-Event-ID`. This stays under Cloud Run's request timeout (5 min default) and stops leaked connections.
- **Cleanup:** the interval stops when `request.signal` aborts (tab closed).
- **Client:** a small client component (`LiveUpdates`) opens the `EventSource`. On events it calls `router.refresh()`, debounced to once per second. The server re-renders the list and React keeps local state (an open edit box stays open). It also shows a status dot: "Live" or "Reconnecting".

Why refresh instead of patching the list in the browser: the server render stays the single source of truth for how a comment looks, and 32 to a few hundred comments re-render in a few ms. Sending only ids keeps events tiny.

### 2. New comments
- Data layer `createComment({ postId, authorName, text })` in `src/lib/comments.ts`: `platform: "fake"`, `externalId: "sim-<uuid>"`, `publishedAt: now`, `status: "new"`.
- `POST /api/comments` with `{ postId, authorName, text }`. Validated with zod: author 1 to 80 chars, text 1 to 1000 chars, post must exist. Returns 201 with the comment id.
- After responding, the route drafts the comment in the background with `after()` from `next/server`, using the same key resolution as the Draft button (visitor cookie key, else server key with the daily cap). A draft failure is saved as `lastError`, the same as Day 2.
- **UI:** "Add a test comment" form at the top of the home page: post dropdown, author, text.
- **Script:** `npm run simulate -- --count 5 --every 3` inserts comments from a small built-in list, one every few seconds, through the same `createComment`. It does not draft (no request, so no `after()`). Running `npm run draft` next shows the drafting live. Used to demo the feed from a second terminal.
- Re-seeding still wipes only `platform: "fake"` data, which includes simulated comments.

### 3. Tracked links
- **When:** inside the existing approve and edit decisions in `src/lib/drafts.ts`. If the final text contains `{{link}}`, create one `Link` and replace every `{{link}}` with `<APP_BASE_URL>/r/<slug>`.
- **Link fields:** `slug`, `targetUrl` (snapshot of `brand.productUrl` at approval time), `replyId`, `commentId`, `postId`, `label` (from the comment). All exist in the Day 1 schema.
- **Slug:** 8 random base62 characters from `crypto.randomBytes` (about 47 bits). Retry up to 3 times on a duplicate key error.
- **One link per reply:** add a unique index on `links.replyId`. A decision can only happen once (the `status: "draft"` filter), so this is a safety net.
- **Order:** the link is created before the reply update. If the reply update then loses the race (409), the link is left unused. Harmless: it has no clicks and points at the right product.
- **No product URL set:** approve or edit with `{{link}}` returns 409 "Set a product URL in Settings first". A reviewer can still edit the placeholder out and save.
- **Settings:** the brand form gets a "Product URL" field. zod: must be an absolute `http:` or `https:` URL, max 500 chars. This is what stops the redirect from pointing at `javascript:` or other schemes.
- **Review screen:** in drafts, `{{link}}` is shown as a grey "[tracked link]" chip. In approved or edited replies, only short links on `APP_BASE_URL` are clickable. Any other URL, and any URL in a draft, stays plain text, because draft text comes from the model, which reads commenter text.
- **Length:** an approved or edited reply must stay within 1000 characters after `{{link}}` is replaced. Checked before the link is created (400 otherwise).
- **Base URL:** new env var `APP_BASE_URL` (`http://localhost:3000` locally, the Cloud Run URL on Day 5).

### 4. Redirect and clicks
- `GET /r/[slug]` Route Handler:
  1. Find the link by slug. Unknown slug: 404 with a plain "Link not found" page.
  2. Insert a `Click` with `linkId`, `postId`, `label`, `userAgent` (cut to 300 chars) and `isBot`.
  3. Respond `302` to `targetUrl` with `Cache-Control: no-store`.
- **302, not 301.** Browsers cache 301s and would skip our server on the next click, so that click would never be counted.
- **Click insert fails:** log it and still redirect. A lost click is better than a broken link for a customer.
- **Bots:** link previews (Slack, Facebook, X, Discord, WhatsApp) fetch links when someone pastes them. `isBot` is true when the user agent contains an exact crawler or script token (`Slackbot`, `facebookexternalhit`, `Twitterbot`, `LinkedInBot`, `Discordbot`, `WhatsApp/`, `TelegramBot`, `Googlebot`, `curl/`, `HeadlessChrome` and similar) or is empty. Broad words like "linkedin" or "bot" are not used: in-app browsers (LinkedInApp, X, Instagram) are real people. Bot clicks are stored but the dashboard counts only human clicks and shows bots as a separate number.
- No IP address stored (same rule as Day 1).
- New field on `clicks`: `isBot: Boolean`. New index on `clicks.linkId`.

### 5. Dashboard (`/dashboard`)
- Server-rendered on each request, same pattern as the home page (`<Suspense>` plus `connection()`).
- Data layer `src/lib/clicks.ts` with `getClickStats()`: one `$facet` aggregation over `clicks` where `isBot: false`:
  - total human clicks
  - clicks by label
  - clicks by post (post titles fetched in one extra query)
- Plus: tracked links created, bot clicks, and a per-link table (slug, comment author, label, clicks, last click time) for the newest 20 links.
- Nav links between Review, Dashboard and Settings.
- No auto-refresh: a reload shows new clicks. See open question 3.

## Decisions
- **SSE over WebSockets.** Updates only go server to browser. SSE is plain HTTP, works through Cloud Run and proxies, and `EventSource` reconnects by itself. Rejected WebSockets: two-way and more setup for no gain here.
- **Poll inside SSE over change streams.** Change streams need a replica set. Local Docker Mongo is a single node (D-003), so it would need a `--replSet` change and an init step. Rejected for Day 3: polling works everywhere today with one indexed query. Revisit at scale (see below).
- **Poll inside SSE over an in-memory event bus.** An in-process `EventEmitter` misses writes from `npm run draft`, `npm run simulate` and other Cloud Run instances. Polling the database sees every writer.
- **`router.refresh()` on events over patching the list in the browser.** One render path, no duplicate formatting logic on the client. Rejected client patching: more code, and it can drift from the server render.
- **Links on approval over links at draft time.** Rejected drafts would create links nobody uses, and redrafting would create more. On approval, one reply gets at most one link.
- **`targetUrl` snapshot over reading the brand URL at click time.** A link that went out keeps pointing where it pointed. Changing the product URL in Settings only affects new links.
- **Random slug over sequential id or hash.** Sequential ids leak volume and are guessable. A hash of the reply id is long. 8 random base62 chars are short and unguessable enough for a demo.
- **`APP_BASE_URL` over the request `Host` header.** The Host header can be spoofed, and the draft script has no request at all.
- **Auto-draft new comments from the form with `after()`.** The demo shows `new` turning into `drafted` live. Uses the visitor's key if set, otherwise the capped server key.

## What breaks at 10x (and 100x)
- **Polling per open tab.** Each tab makes one indexed query every 2 s. 100 open tabs is 50 small queries per second, fine. At 100x: one change stream (or Pub/Sub topic) per instance, fanned out in memory to all its SSE connections.
- **Cloud Run and long connections.** Each open SSE connection counts against instance concurrency (default 80) and keeps an instance billed while open. At scale: raise concurrency for the stream route, or move the feed to a dedicated service.
- **Full list refresh on each event.** Fine for hundreds of comments. At 10x, send the changed comment in the event and patch it in the browser, with pagination (issue #2).
- **Clicks collection growth.** One document per click. At 100x, a time-series collection or pre-aggregated daily counters per link.
- **Bot filtering.** A user-agent list catches common preview bots, not scripted fake clicks. A real product would add rate limits per link and anomaly checks.
- **Open comment form on a public URL.** Anyone can insert comments. Drafts are already under the daily cap. At scale: login, or a cap on simulated comments.

## Requirements
- With the home page open, a comment added from another tab, the form or `npm run simulate` shows up within 3 s without a manual reload.
- A comment drafted by `npm run draft` while the page is open changes from `new` to `drafted` on screen without a reload.
- Closing and reopening the connection (or the server ending it after 4 min) does not lose updates made in between.
- Approving or editing a reply with `{{link}}` stores final text with a real `/r/<slug>` URL and creates exactly one `Link`.
- Approving a reply without `{{link}}` creates no link.
- `GET /r/<slug>` returns 302 to the product URL and adds one click. Unknown slug returns 404 and adds nothing.
- The dashboard shows the new click (by label and by post) after a reload.
- Product URL accepts only absolute http(s) URLs.
- `.env.example` lists `APP_BASE_URL`.

## Invariants
- A reply has at most one link.
- A click always has the `postId` and `label` of its link.
- The redirect only ever goes to a URL that passed the http(s) check.
- No IP address is stored.

## Error behavior
- MongoDB down while streaming: the handler sends an `event: server-error` and ends the stream. Not `error`, which would clash with `EventSource`'s own error event. `EventSource` retries. The page shows "Reconnecting".
- Bad comment body: 400. Unknown post: 404.
- Background draft fails (cap reached, provider error): comment stays `new` with `lastError`, visible on the review screen.
- Approve with `{{link}}` and no product URL: 409 with a clear message.
- Click insert fails: redirect still happens, error is logged.

## Test strategy
Vitest is Day 4. Today, by hand, with numbers in BUILD_LOG:
- Two tabs open. Add a comment in one, time how long until it appears in the other. Record a few runs (expect 0 to 2 s plus render).
- Run `npm run simulate` and `npm run draft` with the page open. Watch comments arrive and turn `drafted`.
- Stop the dev server for a few seconds, add a comment with `mongosh`, start it again. The page catches up after reconnect.
- Approve a `wants_to_buy` reply. Check `links` in `mongosh` and the final text.
- Open the short link: lands on the product URL. Count clicks in `mongosh` and on the dashboard.
- `curl -A "Slackbot-LinkExpanding" -I <short link>`: 302, stored as bot, not counted in human clicks.
- Unknown slug: 404. Product URL `javascript:alert(1)` in Settings: rejected with 400.

## Out of scope
YouTube import (Day 4), automated tests (Day 4), deploy and Atlas (Day 5), posting replies to platforms, UTM parameters, revenue or conversion tracking, UI polish (#2), live updates on the dashboard (see open question 3), the invented-facts issue from Day 2.

## Open questions (my defaults, say if you disagree)
1. **Poll interval.** 2 s. Shorter feels more live but multiplies queries per tab.
2. **Auto-draft from the form.** Yes, in the background with `after()`. The simulate script does not draft, so `npm run draft` can be shown live.
3. **Dashboard live updates.** No, reload to see new clicks. The done-when is met either way. If you want it live, I would reuse the same SSE pattern on clicks (about an hour more).
4. **Bot clicks.** Stored with `isBot: true`, excluded from the main numbers, shown as a separate count.
