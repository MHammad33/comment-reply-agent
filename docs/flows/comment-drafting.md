# Flow: Comment drafting (label + reply draft)
Commit: c5411b9 · Updated: 2026-12-04

The reviewer is the brand's community manager. They work on the review page (`/`), and they never run a script.

## Triggers
A comment reaches `processComment` in four ways:

| # | Trigger | Who starts it | LLM key used |
| --- | --- | --- | --- |
| A | `npm run import:youtube` inserts comments as `new`, then prints "Next: npm run draft" | owner, in a terminal | none; the import does not draft |
| B | `npm run draft` drafts every `new` comment | owner, in a terminal | server key |
| C | "Add a test comment" form, drafted in the background after the response | reviewer | reviewer's key cookie, else server key |
| D | "Draft reply" or "Regenerate" button on one comment | reviewer | reviewer's key cookie, else server key |

## Trace

A. Import (no drafting)
1. `scripts/import-youtube.ts:32` `importVideoComments()` -> inserts `status: "new"` via `$setOnInsert`
2. `scripts/import-youtube.ts:44` prints "Next: npm run draft". Nothing else drafts these comments.

B. Batch script
1. `scripts/draft.ts:38` `resolveLlmConfig(null)` -> server key only
2. `scripts/draft.ts:41` `Comment.find({ status: "new" })`, oldest first
3. `scripts/draft.ts:49` `worker()` x concurrency (default 4), optional `--rpm` pacing
4. `scripts/draft.ts:54` `processComment(id, llm)` -> step P1
5. On error: logs FAIL and moves on. `scripts/draft.ts:62` stops the run only on "daily limit" (our cap).

C. Test comment form
1. `src/app/AddCommentForm.tsx` -> `POST /api/comments`
2. `src/app/api/comments/route.ts:11` `createComment()` -> `status: "new"`
3. `src/app/api/comments/route.ts:17` `llmConfigForRequest()`. With no config, it is not drafted (`draft.skipped`).
4. `src/app/api/comments/route.ts:23` `after(() => processComment())` -> step P1. A failure is only logged. No retry.

D. Buttons
1. `src/app/ReviewItem.tsx:76` "Draft reply" (no reply yet) or `:99` "Regenerate" -> `POST /api/comments/:id/draft`
2. `src/app/api/comments/[id]/draft/route.ts:8` `processComment(id, llmConfigForRequest())` -> step P1
3. `src/lib/http.ts` `handle()` turns `AppError` into its status. The client shows `error` under the card (`ReviewItem.tsx:116`). It is not saved and disappears on reload.

P. Shared drafting path
1. `src/lib/drafts.ts:25` `processComment()`. Rejects approved or rejected comments (`:32`, 409).
2. `src/lib/drafts.ts:42` `triageComment()` -> `src/lib/ai/llm.ts:20`
3. `src/lib/ai/llm.ts:29` `reserveServerKeyCall()` (server key only). Over `LLM_DAILY_CAP`: 429 "daily limit".
4. `src/lib/ai/llm.ts:35` OpenAI SDK, `maxRetries: 2`. Retries 408/409/429/5xx and follows `retry-after` up to 60 s.
5. `src/lib/ai/llm.ts:52` any provider error after retries -> `badGateway` (502), message from `describeProviderError` (`:83`)
6. Failure: `src/lib/drafts.ts:50` saves `lastError`, `attempts += 1`. Status unchanged. Logs `draft.failed`. Rethrows.
7. Success: `src/lib/drafts.ts:59` upserts the `Reply` (`draftText`, `reason`, provider, latency, tokens) with status `draft`
8. `src/lib/drafts.ts:77` comment `status: "drafted"`, `lastError: null`
9. The `updatedAt` change -> `src/app/api/comments/stream/route.ts` (polls every 2 s) -> `src/app/LiveUpdates.tsx` `router.refresh()`, at most once a second

## What the reviewer sees

| Comment state | Card shows (`ReviewItem.tsx`) | Actions |
| --- | --- | --- |
| `new`, never tried | status `new`, no reply | Draft reply |
| `new`, being drafted in background (C) | same as above; nothing says it is in progress | Draft reply (a click starts a second LLM call) |
| `new`, last try failed | red "Last attempt failed: <provider error text>" (`:50`) | Draft reply |
| `drafted` | label, status, "Why: <reason> (provider, ms)", draft text; spam: "No reply suggested" | Approve, Edit, Reject, Regenerate |
| `drafted`, Regenerate failed | old draft kept; error under the card until reload; `lastError` saved but not shown | same |
| `approved` / `rejected` | final text, no actions | none |

The counter line (`src/app/page.tsx:56`) shows totals for new, to review, approved and rejected. The list is sorted by `publishedAt`, newest first (`src/lib/comments.ts:48`).

## Also used by
- Step P1 `processComment`: triggers B, C and D. Integration tests in `tests/integration/drafts.test.ts`.
- Step P2 `triageComment`: also `POST /api/settings/llm/test` (Settings "Test" button, no comment).
- Step P9 feed: every write that changes a comment's `updatedAt` (import, decisions, drafting).

## Patterns
- Errors are `AppError` with an HTTP status. `handle()` passes the message through, and anything else is a 500.
- Provider error text is redacted (key, `org_`/`proj_` ids) before it reaches a log, the database or the UI.
- The comment status only moves forward: `new` -> `drafted` -> `approved`/`rejected`. A failure leaves it where it was.
- Server-key calls are counted per day with an atomic `$inc` before the call.
