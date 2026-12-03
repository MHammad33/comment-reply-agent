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
