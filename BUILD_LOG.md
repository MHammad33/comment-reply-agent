# Build Log

## Day 1: Thu Dec 3, 2026. Foundation

Issue: #1. Branch: `feat/1-day1-foundation`. Design: `docs/day-1-foundation/design.md`.

**Done when: app runs locally and shows 30+ seeded comments from MongoDB.** Met. The page at `localhost:3000` shows 32 comments read from MongoDB.

### What got done
- Next.js 16.5 app (App Router, TypeScript, Tailwind) in the repo root.
- Local MongoDB 7 in Docker (`docker compose up -d`).
- Mongoose models: posts, comments, replies, links, clicks, with indexes.
- Seed script (`npm run seed`): one fake brand (Brewline), 3 posts, 32 handwritten comments, about 8 for each future label.
- Home page lists all comments with author, text, post, platform, status and time.
- `.env.example` committed, `.env*` ignored.
- Started `docs/DECISIONS.md` (decision log) and `docs/INTERVIEW_PREP.md`.

### Decisions and why
- MongoDB: comment shapes differ by platform, and most reads are one whole comment. See D-001.
- Mongoose with one cached connection per process, so dev hot reload does not open new pools. See D-002.
- Mongo in Docker for local dev, Atlas only on deploy. See D-003.
- The page calls a data layer (`src/lib/comments.ts`), not Mongoose directly. Later API routes and tests reuse it. See D-004.
- Seed only deletes `platform: "fake"` data, so real YouTube comments from Day 4 survive a re-seed.
- Clicks copy `postId` and `label` from the link, so the Day 3 dashboard needs no joins.
- Unique index on `(platform, externalId)` for posts and comments, so YouTube re-imports cannot duplicate.

### Tradeoffs and what I'd change at scale
- The page loads every comment. Fine for 32. At 10x, add cursor pagination on `(postId, publishedAt)`. The index is already there.
- Post titles are joined in app code with a second query. At scale, store `postTitle` on the comment.
- One Mongoose pool per Cloud Run instance. With many instances, Atlas connection limits become the cap. Keep `maxPoolSize` small.
- Clicks will grow fastest. At real volume, use a time-series collection or pre-aggregated counters.

### Problems hit and fixes
- Next.js 16 turns on Cache Components by default. A database read outside `<Suspense>` would break the build or get prerendered. Fix: the comment list sits in `<Suspense>` and calls `await connection()`, so it renders per request. The build reports `/` as partial prerender.
- `tsc --noEmit` failed on `LayoutProps` because Next generates that type. Fix: `npm run typecheck` runs `next typegen` first.
- `create-next-app` will not scaffold into a folder that already has files. Fix: scaffolded in a temp folder and copied it in, keeping our README.

### Measured numbers
- Comments seeded: 32. Posts seeded: 3.
- Re-running the seed: still 32 comments and 3 posts (checked in `mongosh`).
- Comments shown on the page: 32 (counted table rows in the browser).
- With MongoDB stopped, the page showed the error message after 5242 ms, then recovered on its own once MongoDB was back.
- Automated tests: 0 (Vitest is Day 4).
- Typecheck, lint and production build: all pass.

## Day 2: Thu Dec 3, 2026. AI labeling, reply drafts, brand voice, review screen

Issue: #4. Branch: `feat/4-day2-ai-drafts`. Design: `docs/day-2-ai-drafts/design.md`.

**Done when: every seeded comment has a label and draft, and I can approve, edit or reject each in the UI.** Met, with one agreed exception: spam gets a label and no reply (decided in design). All 32 comments are labeled, 25 have drafts, 7 spam have none. Approve, edit and reject were each done from the UI and still showed after a reload. Those clicks were on fake-provider drafts before the Groq key arrived. Real drafts use the same routes.

### What got done
- One LLM client for Gemini, Groq, OpenAI and a fake offline provider, all through the OpenAI SDK and Chat Completions.
- One structured call per comment returns label, reason and reply. Validated with zod after every call.
- `brands` collection with voice and sign-off. Posts now point to a brand.
- `npm run draft` with `--limit`, `--concurrency` and `--rpm`. Only drafts comments still `new`.
- Review screen: draft, approve, edit, reject, regenerate.
- `/settings`: provider, model, own API key, test connection, brand voice.
- Visitor keys live only in an encrypted httpOnly cookie. Server key has a daily cap.
- API routes for every action, with 400, 404, 409 and 429 errors.

### Decisions and why
- Gemini, Groq and OpenAI all speak Chat Completions, so one client covers them (D-005). Chose Chat Completions over OpenAI's Responses API because only OpenAI has Responses.
- Free provider during the build to keep cost at zero. Used Groq because that key was easiest to get.
- Visitor key in an encrypted cookie, never in MongoDB (D-006). There is no login, so anything in the database would be shared by every visitor.
- One call for label and draft (D-007).
- Fake provider to build and test without a key, and for Day 4 tests (D-008).
- Approve only succeeds if the draft text is still what the reviewer saw. A regenerate in between returns 409.
- A comment decided by a human cannot be redrafted (409). This blocked the draft script from overwriting a comment rejected in the UI during a run.

### Tradeoffs and what I'd change at scale
- Free tiers are tiny. Groq free allows 8000 tokens per minute for this model, about 8 to 9 calls a minute. At scale: a queue with workers and paid tiers.
- The draft script is one process. At scale, ingestion should enqueue jobs and workers draft.
- The model has no product facts, so it invents some. Human approval catches it today. A real fix needs brand facts in the prompt and an automatic check for refund and discount promises.
- Cookie keys are fine for a demo. A real product needs accounts and a secret manager per tenant.
- Decision writes update the reply and the comment in two steps without a transaction. A crash in between leaves the comment status stale.

### Problems hit and fixes
- Groq returned 429 on tokens per minute, not requests per minute. Added `--rpm` pacing to the draft script. The SDK retries 429s, so some latencies in run 1 include retry waits.
- Run 1 labeled 4 purchase questions as `question`. Run 1 also invented facts (noise levels, a kettle brand, shipping, gift wrap, discount scope). Tightened the prompt with purchase examples and a strict "no facts you were not given" rule.
- Run 2 still invented facts in 6 of 25 drafts, including one refund promise (#24) that the brand voice forbids. A prompt alone does not fix this. Left as a known issue for a follow-up.
- The dev server kept using the fake provider after `.env.local` changed to Groq. It reads env at start. Restarted it.
- Groq rate-limit errors include the account org id. Redacted org and project ids from errors shown to visitors.

### Measured numbers
All real runs: Groq, model `openai/gpt-oss-20b`, server key.

| | Run 1 (first prompt) | Run 2 (tightened prompt) |
|---|---|---|
| Comments drafted | 32 (30 first pass, 2 after 429 retry) | 31 (1 skipped, decided in UI during the run) |
| Labels matching my intent | 28 of 32 | 31 of 31 Groq labels |
| Latency avg | 1341 ms (all 32 stored) | 717 ms |
| Latency median | 649 ms | 721 ms |
| Latency p95 | 4722 ms | 1052 ms |
| Latency max | 11978 ms (includes SDK retry after 429) | 1080 ms |
| Drafts with invented facts | at least 6 (spotted, not a full review) | 6 of 25 (full review) |

- Run 1 average tokens per call: 572 in, 231 out.
- Run 1 ran 2 calls in parallel at up to 25 per minute. Run 2 ran 1 at a time at up to 7 per minute, which avoided all 429s. So run 2 latency is not directly comparable.
- Test connection after restart: Groq answered in 625 ms.
- Server key calls today: 65 by the end of run 2 (cap 200).
- Fake provider checks: 32 drafted, second run made 0 calls. Approve twice gave 200 then 409. Empty edit 400. Approve spam 409. Unknown id 404.
- Key cookie: HttpOnly, SameSite lax, encrypted. Test key found in 0 of 68 MongoDB documents and in no page or response. Tampered cookie ignored.
- Daily cap set to 2 with 5 parallel calls: 2 allowed, 3 rejected with 429.
- Gemini and OpenAI: not tested (no keys). Two calls went to Gemini with a fake key to check the error path: clean 400, key not echoed.
- Automated tests: 0 (Vitest is Day 4). Typecheck, lint, build: pass.

## Day 3: Thu Dec 3, 2026. Live feed, new comments, tracked links, click dashboard

Issue: #7. Branch: `feat/7-day3-live-links`. Design: `docs/day-3-live-links/design.md`.

**Done when: a new comment appears without refresh, and clicking a tracked link adds a click on the dashboard.** Met. A comment posted from another tab showed up on the review page in 0.3 to 2.0 s with no page reload. Clicking a short link in an approved reply recorded a click, and the dashboard showed it after a reload.

### What got done
- Live feed: `GET /api/comments/stream` (SSE). Polls for changed comments every 2 s, resumes from `Last-Event-ID`, heartbeat every 15 s, ends after 4 minutes so the browser reconnects.
- Review page refreshes itself on changes and shows a Live / Reconnecting dot.
- `POST /api/comments` plus an "Add a test comment" form. New comments are drafted in the background with `after()`.
- `npm run simulate -- --count N --every S` adds test comments from a terminal.
- Tracked links: approving or editing a reply with `{{link}}` creates one short link `/r/<slug>` and puts it in the final text.
- `/r/<slug>` records a click and redirects with 302. Link preview bots are stored but not counted.
- `/dashboard`: clicks, links, bot previews, clicks by label, by post, and the 20 newest links.
- Product URL in Settings, http(s) only. Shared nav on all pages.
- Re-seeding also removes links and clicks for fake comments.

### Decisions and why
- SSE that polls MongoDB, not change streams. Local Mongo is a single node, and polling also sees writes from scripts and other instances. See D-009.
- Links are created on approval, one per reply, with a snapshot of the product URL. See D-010.
- 302 with `no-store`, so every click reaches the server. Humans only in the counts. See D-011.
- Base URL comes from `APP_BASE_URL`, not the Host header. Defaults to `http://localhost:3000`.

### Tradeoffs and what I'd change at scale
- Each open tab makes one indexed query every 2 s. Fine for a demo. At about 100 open tabs, move to one change stream per instance and fan out in memory.
- Each SSE connection holds a Cloud Run concurrency slot and keeps the instance billed while open.
- On every change the page reloads its whole comment list from the server. At 10x, send the changed comment and patch it in the browser, with pagination.
- The bot check is a user-agent list. It does not stop scripted fake clicks.
- The comment form is open to anyone on a public URL. Drafts are capped, comment inserts are not.

### Problems hit and fixes
- First timing run: a new comment took 3.3 s to appear, over the 3 s target. The page waited 1 s after each event before refreshing, on top of the 2 s poll. Fix: refresh on the first event right away, then at most once a second. After the fix: 0.3 to 2.0 s.
- Restarting the dev server makes Next's dev client reload the whole page, so the browser could not show the reconnect catch-up. Tested the resume logic on the stream directly with `curl` and `Last-Event-ID` instead.
- `curl` and other script user agents count as bots, so clicks from `curl` do not show as human clicks. Human clicks were tested in the browser.

### Measured numbers
All drafting today used the fake provider (visitor cookie set to fake, and `LLM_PROVIDER=fake` for the script). 0 real LLM calls.

- New comment to visible on the review page, 6 runs from the same browser: 1126, 329, 776, 2039, 1069, 1113 ms (median about 1.1 s, max 2.0 s). Page never reloaded.
- `npm run simulate -- --count 3 --every 2`: each comment showed as `new` on the page within 2 s of insert.
- `npm run draft` on those 3: all three turned `drafted` on the page about 1.2 s after the script finished.
- Resume: a stream opened with an old `Last-Event-ID` replayed the comment written while the server was down. The exact last id did not resend it. A malformed id started from "now".
- MongoDB stopped mid-stream: the stream sent `server-error` and closed. After MongoDB restarted, new streams worked.
- Tracked links: 3 created (2 approvals, 1 edit with two `{{link}}`, both replaced by the same URL). 0 links for replies without `{{link}}`. 0 duplicate links per reply. Re-approve: 409.
- No product URL set: approve with `{{link}}` returned 409 and created no link. `javascript:alert(1)` and `/shop` as product URL: 400.
- Redirect: 302 to the product URL with `Cache-Control: no-store`. Unknown slug: 404. Malformed slug: 404.
- Clicks: 2 human (one UI click in the browser, one browser-like user agent), 1 Slackbot stored as bot. Dashboard showed 2 clicks, 3 links, 1 bot preview, split 1 and 1 across the two posts.
- `POST /api/comments` errors: unknown post 404, bad id 404, empty text 400, author over 80 chars 400, text over 1000 chars 400, bad JSON 400.
- Automated tests: 0 (Vitest is Day 4). Typecheck, lint, build: pass.

### Review fixes
An independent review approved Day 3 with six findings. All six fixed:
- **Feed could miss a late write.** `updatedAt` is stamped by the writer before its write lands, so with several writers an earlier-stamped change could appear after a later one was already sent. Each poll now looks back 5 s and skips changes already sent. Test: wrote A, then B stamped 2 s before A and written 3 s later, while a stream was open. Both arrived, each exactly once.
- **Bot check undercounted humans.** Broad words ("linkedin", "twitter", "bot") matched in-app browsers and phone names like "Cubot". Now only exact crawler and script tokens. Checked 13 user agents: all 8 bots and all 5 humans (LinkedIn app, X app, Instagram, Cubot phone, desktop Chrome) classified right.
- **Draft URLs were clickable.** Now only short links on `APP_BASE_URL`, and only in approved or edited replies. Checked in the browser: a draft with two URLs had 0 links, an approved reply with an outside URL had only our short link clickable.
- **Replay was unbounded.** `Last-Event-ID` is clamped to 10 minutes back and never in the future. A 2020 id replayed 7 comments (the ones changed in the last 10 minutes), not all 46.
- **Edited replies could pass 1000 characters after the link swap.** Checked before the link is created. 980 characters plus `{{link}}`: 400, and no link created.
- **Design said `event: error`, code sends `server-error`.** Design and D-009 updated.
- Live timing after the changes, 5 runs: 1141, 1597, 1476, 1508, 1989 ms. Page never reloaded.

### Not verified
- The browser catching up by itself after a real disconnect. Covered at the stream level only (see Problems hit).
- The 4-minute stream end and reconnect. Not waited out.
- Cloud Run behaviour (timeouts, several instances). Day 5.
- Background drafting with a real provider. Same code path as the Draft button, which was tested with Groq on Day 2.

## Day 4: Thu Dec 3, 2026. YouTube import, automated tests, structured logs

Issue: #9. Branch: `feat/9-day4-youtube-tests`. Design: `docs/day-4-youtube-tests/design.md`.

**Done when: comments from a real YouTube video are imported, drafted and shown on the review page, and `npm test` passes locally and in GitHub Actions.** Partly met. `npm test` passes locally (118 tests). The YouTube import is built and tested against a stub, but has not run against the real API yet (no `YOUTUBE_API_KEY`). GitHub Actions has not run yet (first run is on this branch's PR). Issue #9 stays open until both are done.

**Update Fri Dec 4: met.** CI passed on `main` after the merge. The real YouTube check is below, and it found one bug in the import, fixed on `fix/9-reimport-timestamps`.

### What got done
- YouTube client with plain `fetch` and zod. Key sent in the `X-Goog-Api-Key` header, never in the URL. Clear messages for `videoNotFound`, `commentsDisabled`, `quotaExceeded`, bad key. One retry on 5xx, none on 4xx.
- Mapping: watch, youtu.be, shorts, embed and live URLs or a bare id. Skips the video owner's own comments, empty text and text over 5000 characters. Top-level comments only.
- `npm run import:youtube -- <url|id> [--max N]`. Insert-only (`$setOnInsert`), one `bulkWrite` per page, stops at the first page with nothing new. Prints inserted, existing, skipped, pages and quota units.
- Vitest 5: 86 unit tests next to the code, 32 integration tests in `tests/integration` against a real MongoDB 7.
- Test safety: integration tests refuse any database whose name does not end in `-test`. Any `fetch` to a non-local host fails the test. Tests run with the fake LLM provider and no keys.
- GitHub Actions (`.github/workflows/ci.yml`): lint, typecheck, test with a `mongo:7` service, build. No secrets.
- pino logger (`src/lib/log.ts`): one JSON line per event with `severity` and `message` for Cloud Logging. Keys, cookies and auth headers redacted. All 8 `console` calls in server code replaced. New events: `llm.call`, `draft.failed`, `youtube.import`, `youtube.error`, `click`, `stream.error`, `api.unhandled`.
- `npm run dev:pretty` for readable local logs. `.env.example` lists `YOUTUBE_API_KEY`, `MONGODB_URI_TEST`, `LOG_LEVEL`.

### Decisions and why
- Import is a script, not a button: a public button would let anyone spend the YouTube quota.
- Real MongoDB in tests, not mocks or `mongodb-memory-server`: the bugs that matter are index, atomicity and aggregation behaviour. Same `mongo:7` image locally and in CI.
- Insert-only import: a re-import never resets a human decision or changes approved text.
- CI now rather than Day 5: tests that only run on one laptop stop being run.

### Tradeoffs and what I'd change at scale
- Each video or re-import costs at least 1 quota unit (10,000 a day). Polling many videos needs a schedule that only re-imports active ones, or a quota increase.
- Edited and deleted YouTube comments are not synced after the first import.
- Integration tests share one database and run one file at a time. At 10x, a database per worker.
- One `llm.call` line per comment is fine. At 100x, sample success lines and keep all errors.

### Problems hit and fixes
- Vite reported that `vite-tsconfig-paths` is no longer needed. Switched to Vite's built-in `resolve.tsconfigPaths` and removed the package.
- A cookie tamper test failed about 1 run in 3: it sometimes replaced a character with the same character. Fixed both tamper tests to flip a real bit in the decoded bytes. Then 3 clean runs in a row.
- ESLint treated the test helper `useTestDb` as a React hook (`rules-of-hooks`). Renamed to `setupTestDb`.
- The fake provider returned before the logging code, so local drafts wrote no `llm.call` line. Added it to the fake path.
- npm 11 held back esbuild's install script. Vitest and tsx run fine without it.

### Measured numbers
- Tests: 118 passed in 14 files (86 unit, 32 integration). Full run about 26 s locally, most of it module import.
- Coverage of `src/lib` and route handlers: 78.3% statements, 68.6% branches, 70.7% functions, 79.4% lines. Recorded, not enforced.
- Guard check: with `MONGODB_URI_TEST` pointing at the dev database, the run stopped with "Refusing to run integration tests". Dev comments before and after: 51 and 51.
- Network guard: a probe test that called `www.googleapis.com` and swallowed the error still failed with "Network calls attempted".
- One real Groq draft after the logging change: one `llm.call` line with provider, model, keySource `server`, 1082 ms, 691 input and 398 output tokens. The Groq key was not in the output.
- Import script without network: missing argument, a Vimeo URL and a missing key each stopped with a one-line message before any API call.
- Typecheck, lint, build: pass.

### Not verified (at merge)
- ~~A real YouTube import~~. Done Dec 4, see below.
- ~~GitHub Actions~~. Passed on `main` in 1m29s.
- ~~Drafting real YouTube comments and watching them arrive live~~. Done Dec 4, see below.

### Real YouTube check (Fri Dec 4)
Video: "A Better 1 Cup V60 Technique" (`1oB1oDrDkHM`, James Hoffmann). Picked because it fits the Brewline brand, so the drafts can be judged. 8 quota units in total.

- **Import:** fetched 50, inserted 49, skipped 1 own-channel comment, 1 page, 2 quota units, 1179 ms. YouTube accepts the key in the `X-Goog-Api-Key` header, and real responses pass the zod schemas.
- **Re-import:** inserted 0, existing 49, stopped at the first page. Still 49 comments in the database.
- **Live feed:** imported 5 more with the review page open. The counter went to "5 new" with no reload.
- **Drafting with Groq** (`openai/gpt-oss-20b`): at `--rpm 25 --concurrency 3`, 31 drafted and 20 failed with 429. Groq's free tier allows 8,000 tokens a minute and one draft uses about 1,450, so about 5 drafts a minute. Failed comments stay `new`, so a second run at `--rpm 4 --concurrency 1` drafted all 20 with 0 failures (avg 1028 ms, p95 1550 ms).
- **Labels:** 41 question, 6 complaint, 1 spam, 1 wants_to_buy. Praise and chat have no label, so they land in `question`. The model's own reason on one: "Positive remark, not a question, complaint, wants_to_buy, or spam, but must be classified."
- **Draft quality:** same problem as #6, on real comments. Invented or wrong facts: the V60 is "made from 100% recyclable materials", a 1:15 ratio that does not match the video, "try a coarser grind" for water that drains too fast (finer slows it), bitterness blamed on a grind that is too coarse (usually too fine), and an offer of a replacement mug. Many drafts promise "our team will get back to you", which nobody will do. 2 of 49 drafts dropped the sign-off.

### Bug found and fixed: re-import touched every stored comment
- **Problem:** the re-import moved `updatedAt` on all 49 stored comments to the re-import time. `bulkWrite(..., { timestamps: true })` makes Mongoose `$set` `updatedAt` on matched documents too, not only on inserts. So "existing comments are never changed" was not true, and every re-import sent every stored comment to open review pages as a change.
- **Fix:** `createdAt` and `updatedAt` now go in `$setOnInsert`, with `timestamps: false`.
- **Test:** a new integration test stamps stored comments with an old date, re-imports with one new comment on top, and checks the old stamps are unchanged and the new comment's is newer. It failed before the fix and passes after. 119 tests pass.
- **Real check after the fix:** re-imported the same video. All 54 comments kept `updatedAt` 12:01:16.637.

### Follow-ups
- Draft script: back off and retry on 429 using the provider's "try again in" hint, instead of failing on the first try.
- Labels: add a label for praise and chat, or let the model skip them.
- Grounding and risky-claim flags: #6.

## Day 5 (part A): Fri Dec 4, 2026. Drafting engine: queue, retries, sign-off, card states

Issue: #12 (stays open for part B). Branch: `feat/12-day5-drafting-engine`. Design: `docs/day-5-drafting-trust-inbox/design.md`.

**Done when: after an import, every comment gets a draft with nobody clicking a button or running `npm run draft`, rate limits show as waiting and clear by themselves, and no comment is left showing a raw provider error.** Met for the import path (real run below). After 05:00 tonight, nothing local drafts the 9 comments the daily cap held back until someone runs `npm run draft`. Once deployed, the scheduler calls `/api/jobs/draft` every minute (Day 7).

### What got done
- Sign-off added in code (`withSignOff`), not by the model. Strips a trailing copy whatever the dash, spacing or case, then adds it once.
- Typed `ProviderError` with a kind (`rate_limited`, `daily_cap`, `provider_down`, `bad_output`, `bad_key`), a wait from the `retry-after` headers or Groq's "try again in" text, and a plain message. Raw provider text only goes to the log.
- Drafting queue in MongoDB: `nextAttemptAt`, a 2 min `leaseUntil`, `errorKind`, `failures`. One atomic claim, so a comment is drafted once even with several workers. One shared `ProviderPause` per provider and key, checked by every process.
- Retry rules: rate limits and the daily cap wait as asked and never count toward giving up. Outages back off 30 s, 2 min, 10 min, then stop. Bad output retries once. A rejected key stops at once.
- Every source drafts through `draftPending`: the test form (after the response, its comment first), the YouTube import, `npm run draft` (now with `--watch`), and the new `POST /api/jobs/draft` for the scheduler, closed unless `x-job-secret` matches `JOB_SECRET`.
- Card states on the review page: Queued, Drafting, Waiting (with a live countdown or "resumes at"), Needs attention (plain message and "Draft reply"). Derived from the queue fields, no new status.

### Decisions and why
- Queue in MongoDB, not a job service: the app already depends on it, the claim is one atomic update, and Cloud Scheduler plus one endpoint covers "retry with nobody on the page".
- Automatic drafting uses the server key only. A visitor's key lives in their cookie, which a scheduler can't read.
- Due comments show the shared pause as Waiting, not Queued. Found in the real check: 8 cards said "Queued for a draft" while drafting was paused for 7 hours.

### Problems hit and fixes
- Mongoose ran a schema default with `this` null during `bulkWrite` upserts, so the import silently inserted 0 comments. Fixed the default, and the import now fails loudly if `bulkWrite` reports validation errors.
- **Real-run bug: rate-limit waits were timed from the claim, not the failure.** Groq answered 429 "try again in 1 s" after about 7 s of SDK retry, so the saved wait was already over and the shared pause never held. Every worker went straight into the next 429 (15 wasted calls in the run below). The clock is now read when the call fails. A regression test fails without the fix.
- The drain loop would have failed the whole backlog on a bad key, one comment at a time. It now stops at the first one.

### Measured numbers
- Tests: 204 passed (175 after Task 3). Typecheck, lint, build: pass.
- Sign-off on real Groq drafts: 14 of 14 exact before the queue work (was 43 of 48), 46 of 46 in the run below.
- **Real import with the review page open:** 49 YouTube comments ("A Better 1 Cup V60 Technique") inserted and all 49 drafted in 6 min 4 s with no clicks. 15 transient 429s, all retried by themselves. 0 left in an error state, 0 Needs attention. Cards went Queued → Drafting → drafted live. Average draft latency 5.2 s (Groq queueing near the per-minute limit).
- **Daily cap, live:** a later re-run hit our own 200-call cap. The run stopped with "paused until 05:00", the rest stayed queued, and the cards showed "Today's AI limit is reached, resumes at 05:00 AM".
- Test form: a new comment drafted itself through Groq in 937 ms. Job endpoint: 401 without and with a wrong secret.

### Not verified
- The rate-limit timing fix against real Groq: the daily cap was reached first. Covered by the integration test. Recheck after 05:00 with a burst of `npm run draft`.
- `/api/jobs/draft` with the right secret on a real server (integration test only). Wired up with Cloud Scheduler on Day 7.

## Day 5 (part B): Sat Dec 5, 2026. Brand facts, `other` label, risky-claim flags, buyer-first inbox

Issue: #12 (closed by this PR). Branch: `feat/12-day5-trust-inbox`. Design: `docs/day-5-drafting-trust-inbox/design.md`.

**Done when: on the seeded comments, drafts that invent a fact go from 6 of 25 to at most 1, with 0 sign-off misses, and the inbox opens with the buyers.** Partly met. Invented facts went from 6 of 25 to 2 of 29 (one clear, one borderline), so the "at most 1" target is missed by one. Sign-off misses are 0, and the inbox is buyer-first.

### What got done
- **Brand facts.** One textarea in Settings, one fact per line, up to 3,000 characters. The prompt gives the model only those facts and the post title. For anything else it says the team will check, and it never offers refunds, replacements or discounts that are not written down. The seed has 11 made-up Brewline facts that answer some seeded questions and on purpose leave others open (noise, S1 hopper fit, bulk pricing, water temperature).
- **`other` label** for praise, thanks and chat: a one-line thank-you or no reply. Praise with buying intent stays a buyer.
- **Risky-claim flags.** Plain rules on the model's own words mark `refund`, `discount`, `price`, `shipping`, `availability` and `promise`. Saved on the draft and shown as an amber "Check: ..." line. Approving still works.
- **Buyer-first inbox.** "7 buyers waiting · oldest 4 min · 12 complaints · 48 questions", then Buyers, Complaints, Questions, Other, Being drafted, longest waiting first. Waiting counts from arrival in the inbox (`createdAt`). Spam and Done are collapsed.

### Decisions and why
- Flags from keyword rules, not a second LLM call: free, instant, testable, and no extra rate-limit pressure. They say "this draft talks about X", not "X is wrong".
- Flags come from the model's words before the sign-off, so a brand's sign-off never trips a rule.
- Facts are required when the brand is saved, so an update that leaves them out gets a 400 instead of erasing them.

### Problems hit and fixes
- The dev server kept the old Reply schema after `flags` was added (models are cached across hot reloads), so Mongoose silently dropped the field. Restarting fixed it. Tests and production start fresh.
- Real Groq drafts showed rule gaps: "The holiday sale runs..." missed `discount`, "no price adjustments" missed `refund`, and four soft promises ("let me check with the team and get back to you", "we'll see what we can do") missed `promise`. All are now test cases.

### Measured numbers
Re-seed, then `npm run draft` on Groq (`openai/gpt-oss-20b`, server key, brand facts on). 45 comments due: the 36 seeded ones and 9 YouTube comments the daily cap held back on Friday.

| | Day 2 (no facts) | Day 5 (facts, `other`, flags) |
|---|---|---|
| Seeded comments drafted | 31 | 36 (32 + 4 praise) |
| Drafts with text | 25 | 29 (7 spam with none) |
| Drafts with invented facts | 6 of 25 | **2 of 29** |
| Sign-off exact | not measured (Day 4: 47 of 49) | **29 of 29** |
| Labels matching my intent | 31 of 31 | 35 of 36 |
| Latency avg / median / p95 | 717 / 721 / 1052 ms (1 call at a time, 7 a minute) | 4149 / 2543 / 10474 ms (as fast as Groq allows) |

- **The two invented facts:** "about setting 6–8 on a Burr Grinder S2" for a V60 (the facts give 31 settings, not which one), and "We don't have a combo price" (the facts say nothing about combos). The flags caught the second (`price`) but not the first.
- **Facts used correctly:** espresso (not fine enough), black and white colors, shipping to Canada within 2 business days, 25% off gift bundles until Dec 31, no code needed, no gift wrap but a gift note, sale not stacking with loyalty points, 30-day refund for unused items.
- **Label miss:** "Want to get this as a gift for my dad. Can you do gift wrapping?" became `question`. My intent was `wants_to_buy`.
- **`other`:** 4 of 36 (11%), all four praise comments. "Love this. Is the V60 bundle still available?" stayed a buyer.
- **Flags:** 19 of 29 drafts flagged: promise 9, refund 3, discount 3, shipping 2, availability 2, price 2. Most promises are "I'll check with the team", the honest answer when the facts don't cover a question, but someone has to follow up.
- **Drafting run:** 45 drafted in 3 min 22 s, with 4 rate limits all retried by themselves. The runs now report "provider paused, waiting 1 s", and each retry is scheduled after its failure, so **the Day 5 part A timing fix is confirmed on real Groq** (part A's real run had 15 rate limits).

### Quality issues seen (not fixed here)
- Two buyer drafts are only a link: bulk pricing for a cafe, and "which kettle is that?" even though the kettle is in the facts.
- Over-cautious: "What water temperature for light roasts?" got only "I'll check with the team". General brewing advice is not a brand fact, but the rule now reads that way to the model.
- "A Chemex usually needs a slightly higher coffee-to-water ratio" is shaky general advice, not counted as an invented brand fact.

### Follow-ups
- A verifier step (second call or rules against the fact list) to catch specs like "setting 6–8" that keyword flags can't see.
- Let the model give general brewing advice while keeping brand facts strict.
- Buyer replies should answer the question and add the link, not replace the answer with it.

## Day 6 (PR C): Sat Dec 5, 2026. New look, replies posted, sandbox post page, Report
**Done when: a visitor comments on the sandbox post, the reply is approved in the inbox, and it appears under their comment without a reload, counted on the Report.** Met, checked in the browser with a real Groq draft.

### What got done
- **UI kit and app shell.** Light by default, dark when the system asks. Geist instead of Arial, zinc neutrals. Shared Badge, Button, Card, Avatar and TimeAgo in `src/app/ui/`. One header on every page: product name, Brewline chip, Inbox · Report · Settings · Sandbox ↗, Live dot. Labels read Buyer, Complaint, Question, Other, Spam everywhere.
- **Posting queue** (`src/lib/posting/`). Approve or edit sets `Reply.post` to pending, then `after()` posts it. Atomic claim with a 2-minute lease, the same trick as drafting. Quota and rate limits retry by themselves; anything ambiguous, and a worker that died mid-post, stops at "Not sure it was posted" with a Retry posting button. The card shows Posted, Posting…, Waiting or Not posted.
- **Sandbox post page** (`/sandbox/[postId]`, public). Looks like a social post: brand header, banner, comment form, comments newest first, a Brewline reply under a comment once it is posted. Live, through the same comment feed.
- **Comment limit.** 5 per visitor per 10 minutes, keyed by an HMAC of the last `x-forwarded-for` hop with the server secret. Counts live in a TTL collection; no IP is stored. Comments only go on sandbox posts.
- **Report** (`/report`, `/dashboard` redirects). Last 7 days: replies sent, median time to reply (arrival in the inbox to posted), clicks from replies, approved without edits, and "N buyers answered, median X".

### Decisions and why
- The sandbox adapter makes no external call; the page reads posted replies from our database. The YouTube adapter plugs into the same interface in PR D.
- No automatic retry when posting may have happened: a duplicate public reply is worse than one Retry click.
- Posting state changes touch the comment's `updatedAt`, so open inboxes and sandbox pages refresh through the existing feed with no new stream.
- `Reply.decidedAt` was added for the Report's "approved without edits" window, because posting changes `updatedAt`. Older replies fall back to `updatedAt`.
- The rate limit uses fixed 10-minute windows: one atomic `$inc`, so parallel requests can't slip past. Up to 10 comments can land across a window edge, which is fine for an abuse guard.

### Problems hit and fixes
- `next build` tried to prerender the `/sandbox` redirect route, and its try/catch swallowed Next's bail-out error. Calling `connection()` before the try made it dynamic.
- Setting `createdAt` through Mongoose is silently ignored (timestamps are immutable). A Task 3 test passed only because creation order matched; tests now write it through the raw collection and check an order that differs from creation order.

### Measured numbers
- 294 tests (257 after Day 5). New: posting failure table and Pacific-midnight quota reset (incl. the DST change), parallel posting posts once, dead worker leaves failed, rate limit 6th = 429 and parallel-exact, sandbox thread shows only posted replies, Report matches a hand count.
- Browser: sandbox comment → drafted by Groq in 0.9 s → approved → posted and on the sandbox page within about 3 s, with the tracked link clickable.

### Not verified
- Dark mode contrast was checked by eye, not with a tool.
- The sandbox page on a phone-width screen.

### Follow-ups
- The draft approved in the browser check said "$149" and "ships in 2 business days" (flagged price, shipping). Worth checking those against the brand facts before the demo.

## Day 6 (PR D): Sat Dec 5, 2026. YouTube posting, owner login, automatic import
**Done when: a new comment on a watched video on the connected channel is imported, drafted and shows in the inbox with no clicks, and approving it posts the reply on YouTube; a reply on someone else's video is never posted.** Met in tests with stubbed Google. Not yet run against real YouTube (needs the owner's channel and OAuth client).

### What got done
- **`npm run youtube:connect`.** Loopback OAuth on 127.0.0.1 with PKCE and state, scope `youtube.force-ssl`, offline access. Writes `YOUTUBE_REFRESH_TOKEN` and `YOUTUBE_CHANNEL_ID` to `.env.local` and prints only the channel name.
- **Token helper** (`src/lib/youtube/oauth.ts`). Access tokens cached until a minute before expiry, one shared refresh, `invalid_grant` reported as an expired login. The refresh token never appears in an error.
- **YouTube posting adapter** (`src/lib/posting/youtube.ts`). `comments.insert` with `parentId` and `textOriginal`. Google's errors map to the posting rules: quota waits for midnight Pacific, 429 uses `retry-after`, expired login and deleted comment stop with a plain message, 5xx and network errors stay "Not sure it was posted".
- **Ownership guard.** Imports save the video's `channelId`. Before every attempt, a YouTube reply is checked against `YOUTUBE_CHANNEL_ID`; anything else is "not postable" and YouTube is never called. Videos imported before today have no channel and are never posted to.
- **`POST /api/jobs/tick`** replaces `/api/jobs/draft`: import watched videos (every 5 minutes), post, then draft with the time left of 50 s. Each step in its own try. **`npm run worker`** runs the same tick every 60 s locally.

### Decisions and why
- Two failure kinds beyond the design table, both where the reply surely did not post: `not_sent` (no access token, retry in 5 min) and `rejected` (another 4xx, stop with YouTube's reason).
- `lastImportedAt` is stamped after failed imports too, so a quota error costs one call per 5 minutes, not one a minute.
- Watched videos are an env var, not a Settings field: the live app is public.
- Tests clear every YouTube and OAuth env var, and the existing fetch guard fails any non-localhost call.

### Measured numbers
- 326 tests (294 after PR C). New: OAuth URL, code exchange, token cache and shared refresh, `.env.local` writer; adapter request shape and every error mapping; guard never calls YouTube for another channel or a pre-Day-6 video; tick order, 5-minute import gap, import failure not stopping posting or drafting.
- Real worker, one tick on the dev database: started, no watched videos, nothing due.

### Not verified
- Real Google login, real `comments.insert`, and the Hoffmann video showing "not on your connected channel" in the app. Needs the owner's Desktop OAuth client, channel, video and a second account.

## Day 6 (PR E): Sat Dec 5, 2026. Inbox, Settings and Report in the new look
**Done when: the existing pages use the Day 6 look in light and dark, with no behaviour change.** Met, checked in the browser in both themes.

### What got done
- **Inbox cards:** avatar initial, name, "5 h ago", label badge, post in muted text. The reply sits in a tinted box ("Suggested reply", or a green "Approved reply" / "Your edited reply") with the Check line and a smaller Why line inside. Approve is the one filled button.
- **Status chips only when something is happening or decided:** Queued, Drafting, Waiting, Needs attention, Rejected, and the posting states. A plain drafted card has none.
- **Summary strip** turns emerald while buyers wait; section titles get count bubbles.
- **Settings:** each section is a card, inputs with a focus ring, Save as the primary button. The Provider dropdown has its own chevron inset from the edge, and its options are readable in dark mode (`color-scheme: light dark`, no forced black text).
- **Report:** tables in a bordered card with a tinted header row and tabular numbers.

### Not verified
- Contrast checked by eye, not with a tool.
- In the in-app browser pane, Sandbox ↗ opens in the same tab; real browsers open a new tab (`target="_blank"`).
