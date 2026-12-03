# Day 4: YouTube import, automated tests, structured logs

> Status: Approved 2026-12-03 (open questions accepted with my defaults)

Issue: to be created (#9). Branch: `feat/9-day4-youtube-tests`.

**Done when: comments from a real YouTube video are imported, drafted and shown on the review page, and `npm test` passes locally and in GitHub Actions.**

## Summary
Three pieces:
1. **YouTube import.** `npm run import:youtube -- <video URL or id>` pulls a video's top-level comments with the YouTube Data API and stores them as `platform: "youtube"`. Re-running it adds only new comments. They then flow through the existing draft, review, live feed and link steps unchanged.
2. **Automated tests.** Vitest. Unit tests for the pure logic and integration tests for the service layer against a real MongoDB 7. All tests use the fake LLM provider and a stubbed YouTube client, so they never call a paid or rate-limited API. A GitHub Actions workflow runs lint, typecheck, tests and build on every push and PR.
3. **Structured logs.** pino writes one JSON line per event, with field names Cloud Logging understands. It replaces the 8 `console` calls and adds logs for LLM calls, imports, clicks and stream errors. Secrets are redacted.

Main tradeoffs:
- **Import is a script, not a button.** A public "import any video" button would let strangers spend the YouTube quota (10,000 units a day) and fill the database. A script run by the owner is enough for the demo.
- **Integration tests use a real MongoDB, not mocks.** The code that matters most (atomic decisions, unique indexes, the feed cursor, aggregations) is MongoDB behaviour. Mocks would test our guesses about MongoDB.

## Context
- Comments only come from the seed and the Day 3 test form, all `platform: "fake"`.
- `(platform, externalId)` is already a unique index on posts and comments, and the seed only deletes fake data, so imports can be re-run and survive a re-seed (Day 1).
- 0 automated tests. Every check so far was by hand and recorded in BUILD_LOG.
- Errors go to `console.error` as unstructured text. On Cloud Run (Day 5) these become plain text lines with no severity.
- Node is 24.21, which meets Vitest 5's minimum (24.15). `@types/node` is still `^20`.

## Proposed approach

### 1. YouTube client (`src/lib/youtube/client.ts`)
- Plain `fetch` against `https://www.googleapis.com/youtube/v3`. No `googleapis` SDK: it is large and we need two endpoints.
- `getVideo(videoId)`: `videos.list?part=snippet&id=<id>`. Returns title, channel id, channel title. 1 quota unit.
- `listCommentThreads(videoId, pageToken?)`: `commentThreads.list?part=snippet&videoId=<id>&maxResults=100&order=time&textFormat=plainText`. 1 unit per page of up to 100 threads.
- Every response is validated with zod, the same as LLM output. Unknown extra fields are ignored.
- **API key:** `YOUTUBE_API_KEY` in `.env.local`. Sent in the `X-Goog-Api-Key` header, not the `key=` query parameter, so it never appears in a URL, log or error message. Google documents this header for its Cloud APIs, but the YouTube docs only show `key=`. I will check it on the first real call. If the header is rejected, fall back to `key=` and strip the key from every error and log.
- Timeout 15 s per request. No retries on 403 quota errors (retrying makes them worse). One retry on 5xx.

### 2. Mapping (`src/lib/youtube/map.ts`, pure functions)
- Video to `Post`: `platform: "youtube"`, `externalId: videoId`, `title`, `url: https://www.youtube.com/watch?v=<id>`, `brandId` = the one brand.
- Thread to `Comment`: `externalId` = the top-level comment id, `authorName` = `authorDisplayName`, `text` = `textOriginal` (raw text, no HTML), `publishedAt`.
- **Skipped:**
  - comments by the video's own channel (the brand replying to itself), matched on `authorChannelId.value` = the video's `channelId`
  - empty text after trimming
  - text over 5000 characters (YouTube's own limit is 10,000; nobody reviews an essay)
- **Replies to comments are not imported.** Only top-level comments. A reply thread is a conversation, and drafting brand replies inside other people's threads is a different product decision.

### 3. Import service and script
- `importVideoComments(videoId, { max })` in `src/lib/youtube/import.ts`:
  1. Upsert the post on `(platform, externalId)`. The title is refreshed on every import.
  2. Page through comment threads, newest first, until `max` comments are seen or there are no more pages.
  3. Insert with `bulkWrite` of `updateOne` + `upsert` + `$setOnInsert` on `(platform, externalId)`. Existing comments are never touched, so a drafted or decided comment keeps its state.
  4. Return `{ postId, fetched, inserted, existing, skipped, pages, quotaUnits }`.
- **Stop early:** newest first, so when a whole page is already in the database, the import stops. A re-import of a busy video costs 1 or 2 units, not the full history.
- **Edited comments:** ignored after the first import (the stored text stays). If someone edits a comment after it was drafted, the draft would no longer match it anyway. Noted as a limitation.
- `npm run import:youtube -- <url|id> [--max 200]`. Accepts `watch?v=`, `youtu.be/`, `/shorts/` URLs or a bare 11-character id. `--max` defaults to 200, hard cap 1000.
- It prints the result and the quota used. Drafting stays a separate step (`npm run draft`), so an import never spends LLM quota by surprise.
- Imported comments arrive with `status: "new"`. The live feed shows them appear, and `npm run draft` labels and drafts them.

### 4. Tests (Vitest)
- **Setup:**
  - `vitest`, `vite-tsconfig-paths` and `@types/node@24`, per the Next 16 Vitest guide.
  - No jsdom or React Testing Library: the guide says async Server Components are not supported, and our client components are thin. Testing the UI is out of scope (see below).
  - `npm test` runs once. `npm run test:watch` watches.
- **Two kinds of test:**
  - *Unit* (no database), next to the code as `*.test.ts`:
    - slug generation
    - the bot check
    - feed cursor parsing and clamping
    - link placeholder length
    - URL parsing for YouTube ids
    - YouTube payload mapping and skip rules
    - the fake provider's labels
    - prompt building (the comment cannot close its tag)
    - cookie encryption round trip and tamper rejection
    - product URL validation
  - *Integration* (real MongoDB), in `tests/integration/`:
    - create comment
    - approve, edit and reject, including both 409 races
    - tracked link created once per reply, and none without `{{link}}`
    - redirect route: 302, `no-store`, click stored, bot flagged, 404 for unknown slugs
    - click stats aggregation
    - feed `changesSince` with an out-of-order write
    - YouTube import with a stubbed client: insert, re-import inserts 0, own-channel comments skipped, stop-early, a decided comment untouched by re-import
    - the daily cap under parallel calls
- **Database for integration tests:**
  - `MONGODB_URI_TEST`, which must point at a database whose name ends in `-test`. The setup refuses to run against anything else, so tests can never wipe dev data.
  - Locally, the same Docker MongoDB with a separate database name. In CI, a `mongo:7` service container.
  - Collections are emptied before each test file. Files run one at a time (`fileParallelism: false`), because they share one database.
- **No real network:** the LLM tests use the fake provider. The YouTube tests inject a stub client. A global guard fails any test that calls `fetch` to a non-local host.
- **CI:** `.github/workflows/ci.yml` on push and pull request runs `npm ci`, lint, typecheck, test (with the Mongo service), then build. Node 24, npm cache. No secrets needed.
- **Coverage:** `npm run test:coverage` with the V8 provider, reported in BUILD_LOG. No threshold gate today. A number is recorded, not enforced.

### 5. Logging (pino)
- `src/lib/log.ts` exports one `logger`. pino is on Next 16's default server-external list, so no config change.
- **Output:** JSON to stdout. Fields:
  - `severity` (Cloud Logging's name, mapped from pino levels)
  - `message`
  - `time` in ISO format
  - plus event fields
- **Readable logs locally:** `npm run dev` stays plain. `npm run dev:pretty` pipes through `pino-pretty`, a dev dependency. No pino transports (worker threads) at runtime.
- **Redaction:** `apiKey`, `*.apiKey`, `headers.authorization`, `headers.cookie`, `x-goog-api-key`. Error messages from providers already have org ids stripped (Day 2).
- **Events logged:**
  - `llm.call`: provider, model, keySource, latencyMs, tokens, ok or error
  - `draft.failed`
  - `youtube.import`: videoId, inserted, existing, skipped, pages, quotaUnits, ms
  - `youtube.error`: reason (for example `commentsDisabled`, `quotaExceeded`)
  - `click`: slug, isBot (no user agent, no IP)
  - `stream.error`
  - `api.unhandled`
- Scripts (`seed`, `draft`, `simulate`, `import:youtube`) keep human-readable `console.log` progress output, because a person reads it in a terminal. Their errors go through the logger too.
- `LOG_LEVEL` env var, default `info`. Tests run at `silent`.

## Decisions
- **Script import over a UI button.** See the main tradeoffs. Rejected the button for now: quota abuse on a public URL. A button behind a login fits when accounts exist.
- **Top-level comments only.** Replies need `comments.list` per thread (1 unit each) and raise a product question about replying inside threads. Rejected for Day 4.
- **Insert-only upserts (`$setOnInsert`).** A re-import must never reset a human decision. Rejected "update text on re-import": it silently changes what a reviewer approved.
- **Stop at the first fully known page.** Keeps re-imports at 1 or 2 quota units. Rejected "always fetch everything": wastes quota and time on busy videos.
- **Plain `fetch` + zod over the `googleapis` package.** Two endpoints, a small surface, and the same validation pattern as the LLM client.
- **Real MongoDB in tests over `mongodb-memory-server` or mocks.**
  - Rejected mocks: they would not catch index, atomicity or aggregation bugs.
  - Rejected `mongodb-memory-server`: it downloads a mongod binary on first run and pins its own version. Docker and the CI service container run the same `mongo:7` image as dev.
- **Guard on the test database name.** One wrong env var would otherwise empty the dev database.
- **pino over `console`.** JSON lines with severity are searchable and filterable on Cloud Run. Rejected `winston`: heavier, and pino is already externalised by Next.
- **GitHub Actions now, not Day 5.** Tests that only run on one laptop stop being run. CI needs no secrets, because nothing calls a real API.

## What breaks at 10x (and 100x)
- **YouTube quota.** 10,000 units a day is about 1,000,000 comments imported per day at 100 per page, but every video and every re-import costs at least 1 unit. Polling many videos often needs a quota extension or a smarter schedule (only re-import videos with recent activity).
- **The import is synchronous in one process.** At scale: a scheduled job (Cloud Scheduler to Cloud Run job) per channel, and a queue for drafting.
- **Comment edits and deletions** are not synced. At scale, re-check recent comments and mark deleted ones.
- **Tests share one database and run serially.** Fine for dozens of files. At 10x, one database per worker (`-test-<workerId>`) and parallel files.
- **Log volume.** One `llm.call` line per comment is fine. At 100x, sample the success lines and keep all errors.

## Requirements
- `npm run import:youtube -- <real video URL>` inserts that video's top-level comments as `platform: "youtube"`, with the video as a post.
- Running it again on the same video inserts 0 and costs at most 2 quota units.
- Comments by the video's own channel are not imported.
- A drafted, approved or rejected comment is unchanged after a re-import.
- `npm run seed` does not delete YouTube posts or comments.
- Imported comments show on the review page without a reload, and `npm run draft` drafts them.
- `npm test` passes with MongoDB running and makes 0 calls to non-local hosts.
- Integration tests refuse to run unless the database name ends in `-test`.
- GitHub Actions runs lint, typecheck, tests and build on a PR and passes.
- Server logs are one JSON object per line with `severity` and `message`. No API key appears in any log line.
- `.env.example` lists `YOUTUBE_API_KEY`, `MONGODB_URI_TEST` and `LOG_LEVEL`.

## Invariants
- An import never changes an existing comment.
- Tests never touch a database whose name does not end in `-test`.
- No test calls a real LLM or YouTube.
- No API key in logs, URLs, errors or responses.

## Error behavior
- No `YOUTUBE_API_KEY`: the script stops with "Set YOUTUBE_API_KEY in .env.local".
- Not a valid video URL or id: stops before any API call.
- `videoNotFound` (404), `commentsDisabled` (403), `quotaExceeded` (403), bad key: a clear one-line message, exit code 1, a `youtube.error` log line, nothing written for that page.
- Failure on page 3 of 5: pages 1 and 2 stay imported (each page is its own `bulkWrite`). Re-running continues safely, because inserts are idempotent.
- `MONGODB_URI_TEST` missing or not `-test`: integration tests fail at setup with that message. Unit tests still run.

## Test strategy
- **Automated:** the unit and integration tests above, in CI and locally. Record test count, run time and coverage in BUILD_LOG.
- **By hand, with a real key:**
  - Import one public video with comments. Count comments in `mongosh`, compare with the video page, and record quota units.
  - Re-import it: 0 inserted.
  - Draft them with Groq, and watch them arrive live on the review page.
  - Try a video with comments disabled and a made-up id: check the errors.
  - Check the header-versus-query key question (section 1).
- **Logs:** run the dev server, trigger a draft, a click and an import, and check the JSON lines and that no key appears.

## Out of scope
- importing replies
- scheduled or automatic re-imports
- posting replies back to YouTube (needs OAuth and a channel)
- other platforms
- UI tests (React Testing Library or Playwright)
- coverage gates
- deploy (Day 5)
- the invented-facts issue (#6)
- UI redesign (#2)

## Open questions (my defaults, say if you disagree)
1. **Which video.** A public video with 50 to 200 comments, ideally coffee or product related, so the labels make sense. I need a `YOUTUBE_API_KEY` from you (Google Cloud console, YouTube Data API v3 enabled, key restricted to that API). Without a key, everything except the real import can still be built and tested against the stub.
2. **Max per import.** 200 by default, 1000 hard cap.
3. **Replies.** Not imported (top-level only).
4. **CI on GitHub Actions.** Yes, in Day 4. It needs no secrets.
5. **Drafting after import.** A separate step (`npm run draft`), not automatic.
