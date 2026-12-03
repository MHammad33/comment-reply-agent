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
