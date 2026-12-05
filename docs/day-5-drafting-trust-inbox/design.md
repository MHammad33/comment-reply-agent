# Day 5: Automatic drafting, trusted replies, buyer-first inbox

> Status: Approved 2026-12-04 (open questions accepted with my defaults)

Issue: #12. Branches: `feat/12-day5-drafting-engine` (PR A), `feat/12-day5-trust-inbox` (PR B).
Checked against [PRODUCT.md](../../PRODUCT.md), loop steps 1 to 3. Flow before this change: [docs/flows/comment-drafting.md](../flows/comment-drafting.md).

**Done when:**
1. After a re-seed and a YouTube import, every comment gets a draft **with nobody clicking a button or running `npm run draft`**. Rate limits show as "waiting" and clear by themselves. 0 comments are left showing a raw provider error.
2. Every non-spam draft ends with the exact brand sign-off.
3. On the 32 seeded comments, drafts that invent a fact go from **6 of 25 to at most 1**, counted by reading them like on Day 2.
4. The inbox opens with buyers first and a line like "3 buyers waiting, oldest 12 min".
5. Tests pass locally and in CI.

## Summary
Three changes that make the loop from PRODUCT.md trustworthy before we put it online:
1. **Automatic drafting.** Drafting becomes a small queue in MongoDB. Every new comment, from the test form, the import or later the sandbox and YouTube, is drafted with no button. Failures retry by themselves with backoff, and one shared pause covers provider rate limits. Each card shows a plain state: queued, drafting, waiting, or needs attention.
2. **Trusted replies.** Brands write down their facts in Settings. The model may state only those facts. Drafts that touch money or promises get a visible flag. The sign-off is added in code.
3. **Buyer-first inbox.** Comments are grouped by what they're worth (buyers, complaints, questions, other), with the longest-waiting first, spam hidden, and a "buyers waiting" line.

Main tradeoff: a queue in MongoDB, not a real job system (Cloud Tasks, a Redis queue). It is enough for one brand and a demo, works on one local Mongo and on Atlas, and adds no new service. Its limit is roughly one drafting worker's speed, about 5 drafts a minute on Groq's free tier.

## Context
From the Dec 4 real run (BUILD_LOG "Real YouTube check") and the flow map:
- Imported comments are never drafted unless the owner runs `npm run draft`. The reviewer never runs scripts.
- A failed draft shows raw provider text in red ("Groq error 429: Rate limit reached for model ... TPM: Limit 8000...") and is never retried.
- 20 of 51 batch drafts failed with 429 even though the SDK already retries twice. Several workers each retried on their own and used up one shared 8,000 tokens-a-minute budget.
- A comment being drafted in the background looks the same as an untouched one. Clicking "Draft reply" then starts a second LLM call.
- Drafts invent facts: "100% recyclable", a wrong ratio, refunds, a replacement mug. The model has no facts to work from, only the post title.
- 2 of 49 drafts dropped the sign-off. 41 of 49 real comments were labeled `question` because praise and chat have no label, which would bury real questions in a buyer-first inbox.
- The list is sorted by `publishedAt`, newest first, with no grouping.

## Proposed approach

### 1. Drafting queue (`src/lib/drafting/`)
**New fields on `Comment`**, no new collection:
- `nextAttemptAt: Date | null`: when an automatic attempt may run. Set to "now" when a comment is created or imported.
- `leaseUntil: Date | null`: a worker holds the comment until then (2 minutes). This stops two workers or a button click from drafting the same comment twice.
- `errorKind: "rate_limited" | "daily_cap" | "provider_down" | "bad_key" | "bad_output" | null`, next to the existing `lastError` (now a plain message) and `attempts`.

**`claimNext()`** is one atomic `findOneAndUpdate`: `status: "new"`, `nextAttemptAt <= now`, lease empty or expired, oldest `nextAttemptAt` first, then set `leaseUntil = now + 2 min`. An index on `{ status: 1, nextAttemptAt: 1 }` backs it.

**`draftPending({ maxComments, maxMs })`** loops: check the shared pause, claim, call `processComment`, release. It stops when nothing is due, a limit is reached, or the provider is paused. Every caller runs this same function.

**One shared pause per provider and key** (new tiny collection `ProviderPause`, `_id` like `"groq:server"`, `pausedUntil`). After a rate limit it is set to `now + retryAfter`. Every worker in every process (script, server, later several Cloud Run instances) checks it before claiming. This replaces the in-memory pause in the first design, because the server and a script are separate processes.

**What happens after a failure** (`errorKind` from `src/lib/ai/llm.ts`):
| Kind | From | Next attempt | Card shows |
| --- | --- | --- | --- |
| `rate_limited` short (60 s or less) | provider 429 | `now + retryAfter` and a shared pause | "Waiting for Groq, retrying in about 40 s" |
| `rate_limited` long (over 60 s) | provider 429, daily quota | `now + retryAfter` and a shared pause | "Groq's daily limit reached, resumes at 05:00" |
| `daily_cap` | our `LLM_DAILY_CAP` | next UTC midnight | "Today's AI limit reached, resumes at 05:00" |
| `provider_down` | 5xx, timeout, network | backoff 30 s, 2 min, 10 min, then stop | "Groq is not responding, retrying in 2 min" |
| `bad_output` | schema mismatch, refusal | one retry after 30 s, then stop | "The AI returned an unusable answer" |
| `bad_key` | 401, 403 | stop | "The AI key was rejected. Check Settings." |

**"Stop"** means `nextAttemptAt: null`, so the card shows **Needs attention** with the plain message and a "Draft reply" button. Rate limits and the daily cap never count toward stopping, because they always clear.

**Provider errors** become a typed `ProviderError` with `kind` and `retryAfterMs`. `retryAfterMs` comes from the `retry-after-ms` header, then the `retry-after` header, then Groq's "try again in 2.445s" / "7m12.5s" text, and defaults to 10 s. The raw provider text goes only to the log (redacted as today). The API returns 429 for rate limits and the daily cap, 401 for a bad key, and 502 for the rest. SDK `maxRetries` drops from 2 to 1: it covers a one-off blip, and the queue handles everything longer.

**Who runs `draftPending`:**
| Caller | When | Key |
| --- | --- | --- |
| Test form / sandbox (`POST /api/comments`) | `after()` the response, up to 1 comment | server key |
| `npm run import:youtube` | right after the import, up to the number inserted | server key |
| `POST /api/jobs/draft` (new) | Cloud Scheduler every minute once deployed (wired on Day 7). Needs the `x-job-secret` header to match `JOB_SECRET`. | server key |
| `npm run draft` | once; `--watch` loops every 10 s, as the local stand-in for the scheduler | server key |

**Automatic drafting always uses the server key** (or the fake provider when none is set). A visitor's own key lives in their cookie, which a scheduler can't read. It is still used for their own Draft and Regenerate clicks.

**Buttons:** "Draft reply" (on Needs attention) and "Regenerate" claim the same lease first. If the comment is already being drafted, the answer is 409 "Already drafting this comment". The card already shows that state, so this is rare.

### 2. Card states (`src/app/ReviewItem.tsx`)
The state is derived from the fields; there is no new `status` value:
- **Queued**: `new`, due now, no lease → "Queued for a draft"
- **Drafting**: lease active → "Drafting..."
- **Waiting**: `nextAttemptAt` in the future → the waiting message from the table, with a countdown worked out from `nextAttemptAt`
- **Needs attention**: `new` with `nextAttemptAt: null` → the plain message and a "Draft reply" button
- `drafted` / `approved` / `rejected`: as today

The live feed already refreshes the page on every comment change, so claiming, failing and drafting show up without a reload.

### 3. Sign-off in code
- The prompt stops asking for a sign-off and says: "Do not add a sign-off or the brand name at the end. It is added for you."
- `withSignOff(reply, signOff)` (pure function) removes a trailing copy of the sign-off if the model added one anyway (ignoring `-`/`–`/`—`, spaces and case), then appends `" " + signOff`. An empty sign-off changes nothing. Spam (`reply: null`) gets nothing.
- `processComment` applies it before saving. Edited replies stay exactly as the reviewer wrote them.
- The fake provider stops adding the sign-off itself.

### 4. Brand facts
- `Brand.facts`: free text, one fact per line, up to 3,000 characters. Edited in Settings, in a textarea under the voice.
- The seed gets a short, made-up Brewline fact list: shipping countries, free-shipping threshold, returns policy, the three products with a few specs each, the holiday sale and its end date, and no gift wrap.
- Prompt: the facts go in a `Brand facts` block. The rules become: state product, price, shipping, refund, availability or policy facts **only** if they are in the brand facts or the post title. If the comment needs a fact that isn't there, say you'll check with the team, without guessing. Never offer refunds, replacements or discounts that aren't in the facts.
- **Risky-claim flags** (`src/lib/ai/flags.ts`, pure function): plain keyword and pattern rules on the draft text decide which topics it touches: `refund`, `discount`, `price`, `shipping`, `availability`, `promise` ("we'll get back to you", "we'll send"). They are saved on the reply as `flags: string[]` and shown as an amber "Check: refund, shipping" line on the card. Approving is still allowed.

### 5. Labels: add `other`
- `LABELS` gains `other`: praise, thanks, chat, or opinions that need no information ("Loved the vibe", "Thanks for the video").
- `other` gets a short thank-you (or `null` if nothing is worth saying). It sits last in the inbox. It is never a tracked-link label.

### 6. Buyer-first inbox (`src/app/page.tsx`, `src/lib/comments.ts`)
- **Summary line** at the top: "**3 buyers waiting** · oldest 12 min · 5 complaints · 9 questions". It counts comments that are drafted but not decided.
- **"Waiting"** is measured from when the comment **reached the inbox** (`createdAt`), not when it was posted. Imported YouTube comments can be months old, and the number we care about is how fast the team replies once it can see a comment. The report on Day 6 uses the same start time.
- **Sections**, in this order, oldest waiting first inside each:
  1. Buyers (`wants_to_buy`)
  2. Complaints
  3. Questions
  4. Other
  5. Being drafted (queued, drafting, waiting, needs attention)
  6. Spam, collapsed: "12 spam hidden, show"
  7. Done (approved and rejected), collapsed: "40 done, show"
- Collapsing uses `<details>`, so no client state is needed. There is no visual redesign beyond this (#2).

## Decisions
- **Queue in MongoDB, not Cloud Tasks or Redis.** No new service and it works the same locally and on Atlas. A real job system pays off with many brands and thousands of comments an hour. Revisit then.
- **A shared pause stored in MongoDB, not in memory.** The server, the scripts and later several Cloud Run instances are separate processes, and they must all back off from the same provider limit.
- **Leases instead of a `drafting` status.** A crashed worker's lease simply runs out after 2 minutes and the comment is claimed again. A status would need cleanup code to rescue stuck comments.
- **Automatic drafting uses only the server key.** It is the only key a background job can reach. The daily cap still protects it.
- **Flags from keyword rules, not a second LLM call.** They are free, instant, testable and explainable to a reviewer, and they add no rate-limit pressure. They can't tell a supported claim from an invented one. That needs a verifier call, noted as next for #6.
- **Facts as free text, not a structured form.** One textarea is quick to fill in and easy for the model to read. Structured fields (countries, policies) would need more UI and would never cover everything a brand wants to say.
- **Add `other` now.** Without it, praise lands in Questions and buries real questions, which works against the buyer-first inbox.
- **"Waiting" counted from arrival in the inbox.** It is honest about what the team controls and keeps imported old comments from distorting the numbers.

## Requirements
- R1: A created or imported comment has `nextAttemptAt = now` and is drafted with no human action, by `after()`, the import, the job endpoint or `--watch`.
- R2: Two workers never draft the same comment at the same time. A button click during an active lease gets 409.
- R3: A provider rate limit sets a shared pause. No worker in any process starts a call for that provider and key until it ends.
- R4: Rate limits and the daily cap always reschedule and never end in Needs attention. `provider_down` stops after 3 automatic tries, `bad_output` after 2, and `bad_key` at once.
- R5: The UI and the API never show raw provider text. Logs keep it, redacted.
- R6: `POST /api/jobs/draft` without the right `x-job-secret` gets 401 and does nothing. With no `JOB_SECRET` set, it always gets 401.
- R7: Every non-spam draft ends with exactly `" " + signOff`, once.
- R8: The prompt includes the brand facts, and a draft mentioning a refund, discount, price, shipping, availability or a promise carries those flags.
- R9: The inbox order and summary line match section 6. Spam and done items are collapsed.
- R10: `other` is a valid label everywhere `LABELS` is used, and the seed gets a few praise comments with that intended label.

## Invariants
- Approved and rejected comments are never drafted again.
- An existing human decision is never changed by any automatic path.
- One `reserveServerKeyCall` per real LLM call. Retries reserve again, so the daily cap counts real calls.
- Keys and provider account ids never appear in the UI, the database or logs.

## Error behavior
- A worker dies in the middle of a call: the lease runs out after 2 minutes, and the next run claims the comment again.
- A `ProviderPause` that is too long (bad header): capped at 24 hours.
- The job endpoint takes more than `maxMs` (default 50 s, under the Cloud Run timeout): it stops claiming and returns `{ drafted, failed, paused, remaining }`.
- A reply over 1,000 characters once the sign-off is added: stored as is. Approving it hits the existing 400, and the reviewer edits it.

## Test strategy
- **Unit:**
  - `parseRetryAfter` (headers and Groq text)
  - provider error → `kind` mapping
  - `withSignOff` cases
  - `riskFlags` cases, including that "we ship to Canada" flags `shipping` and plain thanks flags nothing
  - card state derivation
  - inbox grouping and order, and the summary line
- **Integration (real MongoDB, fake provider, injected clock):**
  - Claim is exclusive: two parallel `draftPending` runs never draft the same comment twice.
  - An expired lease gets claimed again.
  - A rate limit sets the shared pause, and a second run claims nothing until it ends.
  - Each `errorKind` reschedules or stops as in the table.
  - The job endpoint checks the secret.
  - The import drafts what it inserted.
  - Approved and rejected comments are never claimed.
  - A failing fake provider mode is added for these tests.
- **Real checks, recorded in BUILD_LOG:**
  - Re-seed, then import 50 YouTube comments with the review page open. Watch them go queued → drafting → drafted with no clicks, and count rate-limit waits, the time to drain, and any Needs attention.
  - Read the 32 seeded drafts for invented facts against the Day 2 baseline of 6 of 25.
  - Count sign-off misses (target 0).
  - Screenshot the buyer-first inbox.

## Out of scope
- The sandbox post page, posting replies to platforms, YouTube OAuth, the value report and its `decidedAt` field: Day 6.
- Wiring Cloud Scheduler to `/api/jobs/draft`: Day 7, with the deploy.
- A verifier LLM call that checks claims against the facts (#6, next).
- Accounts, multiple brands, visual redesign (#2).

## Open questions
None blocking. Defaults unless you say otherwise:
- **Size:** this is more than one evening. I'd split it into **two PRs**: (A) queue, states, error kinds and sign-off; (B) facts, flags, `other` and the inbox. A is the base for Day 6.
- **Seed facts:** I'll write a made-up Brewline list (shipping, returns, 3 products, holiday sale). You can edit it in Settings.
- **Retry limits:** `provider_down` 3 tries (30 s, 2 min, 10 min). Lease 2 minutes. Job run capped at 50 s.
