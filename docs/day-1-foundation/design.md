# Day 1: Foundation (repo, models, seed, comment list)

> Status: Approved 2026-12-03

## Summary
Set up a Next.js + TypeScript app backed by MongoDB, define the five data models, seed one fake brand with 30+ realistic comments, and show them on one page.
Main tradeoff: the page reads MongoDB directly from a server component through a small data layer, instead of going through an API route. Simpler today, and the API route comes later (Day 3/4) on top of the same data layer.

## Context
Empty repo (README only). Node 24, npm 11 and Docker are installed. No local `mongod`.

## Proposed approach
1. Scaffold with `create-next-app` (App Router, TypeScript, ESLint, Tailwind, `src/` dir).
2. Local MongoDB runs in Docker via `docker-compose.yml` (`mongo:7`, port 27017, named volume). Atlas comes on Day 5; only `MONGODB_URI` changes.
3. Mongoose for schemas. One cached connection helper (`src/lib/db.ts`) so Next.js hot reload does not open a new connection on every request.
4. Models in `src/models/`: `Post`, `Comment`, `Reply`, `Link`, `Click`.
5. Data layer in `src/lib/comments.ts`: `listComments()` returns comments joined with their post title. The page never touches Mongoose directly.
6. `scripts/seed.ts` (run with `npm run seed` via `tsx`): wipes posts and comments, inserts 3 posts and 32 handwritten comments for one fake brand.
7. `src/app/page.tsx`: server component, table of comments (author, text, post, platform, status, time) plus a total count.

## Data model

| Collection | Fields | Indexes |
|---|---|---|
| posts | `brand`, `platform` (`fake` \| `youtube`), `externalId`, `title`, `url`, `createdAt` | unique `(platform, externalId)` |
| comments | `postId`, `platform`, `externalId`, `authorName`, `text`, `status` (`new` \| `drafted` \| `approved` \| `rejected`), `label` (null until Day 2), `publishedAt`, `createdAt` | unique `(platform, externalId)`, `(postId, publishedAt desc)` |
| replies | `commentId`, `draftText`, `finalText`, `status` (`draft` \| `approved` \| `edited` \| `rejected`), `model`, `latencyMs`, `createdAt` | `commentId` |
| links | `slug`, `targetUrl`, `replyId`, `commentId`, `postId`, `label`, `createdAt` | unique `slug` |
| clicks | `linkId`, `postId`, `label`, `userAgent`, `createdAt` | `(postId)`, `(label)` |

Notes:
- `label` lives on the comment (one label per comment, read on every list). The reply draft is its own document because it has its own lifecycle (draft, edit, approve).
- `clicks` copies `postId` and `label` from the link so the Day 3 dashboard can group with one aggregation and no joins.
- `(platform, externalId)` unique index makes YouTube imports on Day 4 idempotent (re-pulling the same video does not duplicate).
- No IP address stored on clicks. Not needed for the dashboard.
- Only posts and comments get data today. The other three collections exist as schemas only.

## Decisions
- **Mongoose over the native driver**: schema validation and typed models for little cost. Rejected native driver + zod because it is more code for the same safety on Day 1.
- **Docker Mongo over Atlas for local dev**: works offline, free, resettable. Rejected Atlas-from-day-1 because a shared remote DB makes seeding and tests slower and riskier.
- **Handwritten seed comments over faker**: Day 2 labeling needs realistic text across all 4 labels (question, complaint, wants_to_buy, spam). Random lorem text would make labels meaningless. Roughly 8 per label.
- **Seed wipes and reinserts**: idempotent, safe to re-run. It only touches posts and comments.
- **Server component reads data layer directly**: no extra HTTP hop. The data layer is what the Day 4 tests and future API routes will call.

## What breaks at 10x (and 100x)
- **The list page.** It loads every comment. At 10x (300+) it gets slow and long. Fix: cursor pagination on `(postId, publishedAt)`; the index is already in place. Not doing it today because 32 rows do not need it.
- **Joining post titles.** Done with `populate`, which is a second query. Fine at this size; at scale, denormalize `postTitle` onto comments or use one `$lookup`.
- **Connections.** One cached Mongoose connection per Node process is fine on Cloud Run with a small pool. At high instance counts, Atlas connection limits become the cap; set `maxPoolSize` low.
- **Clicks collection.** Grows fastest of all. At real volume it wants a time-series collection or pre-aggregated counters. Out of scope for this project, will note it in the README tradeoffs.

## Requirements
- `docker compose up -d` then `npm run seed` then `npm run dev` shows a page with 32 comments read from MongoDB.
- Re-running `npm run seed` leaves exactly 32 comments (no duplicates).
- `.env.local` holds `MONGODB_URI`; `.env*` is gitignored except `.env.example`, which is committed with empty values.
- `npm run build` and `npm run lint` pass.

## Error behavior
- Missing `MONGODB_URI`: throw a clear error at connect time naming the variable.
- Mongo not reachable: the page shows a short error message instead of a blank crash.

## Test strategy
Vitest is Day 4 per the plan. Day 1 is verified by hand: seed, load the page, count rows (also check count in `mongosh`), re-seed and confirm the count stays 32, run build and lint.

## Out of scope
OpenAI, brand voice, approve/edit/reject UI, SSE, tracked links, YouTube, tests, logging, Docker image for the app, deploy.

## Open questions (need your answer before build)
1. **Brand storage.** You listed 5 models with no `brands` collection. Today I put `brand` as a string on posts. Day 2 needs a brand voice setting somewhere. Add a small `brands` collection now (name, voice), or wait until Day 2? My default: wait until Day 2.
2. **Branch naming.** You said "best practices, not feature/ fix/". My default: `<type>/<issue-number>-<short-slug>` with short conventional types, for example `feat/1-day1-foundation`, `fix/7-seed-duplicates`, `docs/12-readme`, `chore/...`. If you meant something else (for example no type prefix at all, like `1-day1-foundation`), tell me.
3. **Merging.** I work in a git worktree, so I cannot check out `main` here. Two options: (a) I commit on the branch, you push and squash-merge a PR on GitHub (I can open the PR with `gh` after you push); (b) I squash-merge locally into `main` from the main checkout and you push `main`. My default: (a), since PRs linked to issues show the workflow best to a reviewer.
4. **Fake brand.** My default: "Brewline", a small coffee gear brand (grinders, pour-over kits). Three posts: a product launch, a how-to video, a holiday sale. Fine?
