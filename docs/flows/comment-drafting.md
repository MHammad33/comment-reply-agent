# Flow: Comment drafting (label + reply draft)
Commit: 9099a26 + Day 5 Task 5 · Updated: 2026-12-04

The reviewer is the brand's community manager. They work on the review page (`/`), and they never run a script.

## Triggers
Every automatic path goes through the drafting queue (`draftPending`). Only the buttons draft one comment directly.

| # | Trigger | Who starts it | LLM key used |
| --- | --- | --- | --- |
| A | `npm run import:youtube` inserts comments as `new`, then drains the queue | owner, in a terminal | server key |
| B | `npm run draft` drains the queue once; `--watch` keeps going | owner, in a terminal | server key |
| C | "Add a test comment" form, its comment drafted first after the response | reviewer | server key |
| D | `POST /api/jobs/tick` with `x-job-secret` (Cloud Scheduler, once deployed; `npm run worker` locally) | scheduler | server key |
| E | "Draft reply" (Needs attention only) or "Regenerate" button | reviewer | reviewer's key cookie, else server key |

## Trace

A. Import
1. `scripts/import-youtube.ts:36` `importVideoComments()` -> inserts `status: "new"`, `nextAttemptAt: now` via `$setOnInsert`
2. `scripts/import-youtube.ts:53` `drainQueue()` -> step Q0

B. Batch script
1. `scripts/draft.ts:29` `drainQueue({ watch, maxComments })` -> step Q0

C. Test comment form
1. `src/app/AddCommentForm.tsx` -> `POST /api/comments`
2. `src/app/api/comments/route.ts:12` `createComment()` -> `status: "new"`, due now
3. `src/app/api/comments/route.ts:15` `after(() => draftPending({ preferId, maxComments: 1 }))` -> step Q1. If `after()` is lost, the comment stays due for the next run.

D. Job endpoint
1. `src/app/api/jobs/tick/route.ts:13` `isJobAuthorized()`: 401 unless `JOB_SECRET` is set and the header matches
2. `src/lib/jobs/tick.ts` `runTick()`: imports due watched videos, `postPending()`, then `draftPending({ maxMs: time left of 50 s })` -> step Q1 (`maxDuration = 60`)

E. Buttons
1. `src/app/ReviewItem.tsx:81` "Draft reply" or `:104` "Regenerate" -> `POST /api/comments/:id/draft`
2. `src/app/api/comments/[id]/draft/route.ts:5` `processComment(id, llmConfigForRequest())`
3. `src/lib/drafts.ts:38` `acquireLease()` (`src/lib/drafting/lease.ts:36`): 409 if decided or already drafting. Resets `failures`.
4. `src/lib/drafts.ts:39` `draftLeased()` -> step P1

Q. Queue
0. `src/lib/drafting/drain.ts:28` `drainQueue()`: loops `draftPending`. Sleeps through a pause of 2 min or less, stops on a longer one or a rejected key. Watch mode idles 10 s when nothing is due.
1. `src/lib/drafting/queue.ts:34` `draftPending()`: `backfillDue()`, then per comment: check the shared pause (`lease.ts:71`), stop if paused
2. `src/lib/drafting/queue.ts:55` `claimNext()` (`lease.ts:19`): one atomic `findOneAndUpdate` on `status: "new"`, due, lease free. Sets `leaseUntil = now + 2 min`.
3. `src/lib/drafting/queue.ts:59` `draftLeased()` -> step P1. Stops the run on `bad_key`.

P. Shared drafting path
1. `src/lib/drafts.ts:47` `draftLeased()` loads post and brand
2. `src/lib/drafts.ts:60` `triageComment()` -> `src/lib/ai/llm.ts:20`
3. `src/lib/ai/llm.ts:37` `reserveServerKeyCall()` (server key only). Over `LLM_DAILY_CAP`: `ProviderError("daily_cap")` until UTC midnight.
4. `src/lib/ai/llm.ts:45` OpenAI SDK, `maxRetries: 1`
5. `src/lib/ai/llm.ts:59` any failure -> `toProviderError()`: kind, wait, plain message. Raw text only to the log.
6. Failure: `src/lib/drafts.ts:68` `recordFailure()` with the clock read at failure time. Rate limit or daily cap: `pauseProvider()` (`:130`). A `new` comment gets `afterFailure()` (`src/lib/drafting/schedule.ts:24`): `nextAttemptAt` or null (stop). Saves `lastError`, `errorKind`, releases the lease. Rethrows.
7. Success: `src/lib/drafts.ts:76` upserts the `Reply` with `withSignOff()` applied, status `draft`
8. Comment `status: "drafted"`, queue fields cleared, lease released
9. The `updatedAt` change (claim, failure, success) -> `src/app/api/comments/stream/route.ts` -> `src/app/LiveUpdates.tsx` `router.refresh()`

## What the reviewer sees

`src/lib/comments.ts:74` `draftingState()` (`src/lib/drafting/state.ts:26`) works out the state on the server, including the shared pause (`comments.ts:104`). `ReviewItem.tsx:138` `DraftingLine` renders it with a one-second clock.

| State | Fields | Card shows | Actions |
| --- | --- | --- | --- |
| Queued | `new`, due, no lease, not paused | "Queued for a draft" | none |
| Drafting | lease active | "Drafting..." | Regenerate disabled |
| Waiting | `nextAttemptAt` in the future, or due while the key is paused | "Waiting for Groq, retrying in 40 s", "Groq is not responding, retrying in about 2 min", "Today's AI limit is reached, resumes at 05:00 AM", "Drafting is paused, resumes at ..." | none |
| Needs attention | `new`, `nextAttemptAt: null` | "Needs attention: <plain message>" | Draft reply |
| `drafted` | | label, "Why: ...", draft text with the sign-off | Approve, Edit, Reject, Regenerate |
| `approved` / `rejected` | | final text | none |

## Also used by
- Step P1 `draftLeased`: the queue (A to D) and the buttons (E).
- Step P2 `triageComment`: also `POST /api/settings/llm/test` (Settings "Test" button, no comment).
- Step P9 feed: every write that changes a comment's `updatedAt`.

## Patterns
- Errors are `AppError` with an HTTP status. `ProviderError` adds `kind` and `retryAfterMs`: 429 for limits, 401 for a bad key, 502 otherwise.
- Provider error text is redacted before it reaches a log, and only plain messages reach the database or the UI.
- The comment status only moves forward: `new` -> `drafted` -> `approved`/`rejected`. Queue fields say where a `new` comment is.
- Automatic drafting always uses the server key, because a scheduler can't read a visitor's cookie.
- Tests inject the clock (`now: () => Date`) and `sleep`; `FAKE_LLM_FAIL=kind[:ms]` makes the fake provider fail on demand.
