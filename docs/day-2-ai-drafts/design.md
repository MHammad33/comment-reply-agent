# Day 2: AI labeling, reply drafts, brand voice, review screen

> Status: Approved 2026-12-03 (rev 2: multi-provider, bring your own key, fake provider)

Issue: #4. Branch: `feat/4-day2-ai-drafts`.

## Summary
Each comment goes through one LLM call that returns a label and a reply draft in the brand's voice, as structured output. The LLM provider is switchable: Gemini (free tier, default), Groq (free tier) or OpenAI. The server owner sets a default key in env. A visitor can bring their own key, stored only in their own encrypted cookie. A review screen lets a human approve, edit or reject each draft. Brand voice is editable.

Main tradeoffs:
- One call for label and draft (cheaper, faster) instead of two specialized calls (more control per task).
- Chat Completions API for every provider (portable) instead of OpenAI's newer Responses API (OpenAI-only).

## Context
Day 1 has 32 seeded comments with `status: "new"` and `label: null`. The `replies` collection exists but is empty. Brand is a plain string on posts. Paid OpenAI usage should be avoided for now.

## Proposed approach

### 1. Providers (`src/lib/ai/providers.ts`)
All three speak the OpenAI Chat Completions format, so one client (`openai` npm package) covers all of them. Only base URL, key and model change.

| Provider | Base URL | Default model | Structured output |
|---|---|---|---|
| Gemini (default) | `https://generativelanguage.googleapis.com/v1beta/openai/` | `gemini-3.5-flash-lite` | `response_format` json_schema (compat layer is marked beta) |
| Groq | `https://api.groq.com/openai/v1` | `openai/gpt-oss-20b` | json_schema with `strict: true` |
| OpenAI | `https://api.openai.com/v1` | `gpt-6-luna` | json_schema with `strict: true` |

| Fake | none | `fake` | Deterministic answers from keyword rules. No network, no key. |

- Model ids checked against provider docs on 2026-12-03. Each can be overridden.
- **Fake provider**: picks a label from simple keyword rules and returns a canned reply. Used to build and test the full flow without a key, and by the Day 4 tests so they never call a real model. Never counts toward real metrics, and BUILD_LOG numbers come only from real providers. Replies record `provider: "fake"` so they are easy to spot and redraft.
- Every response is also validated with zod in our code, whatever the provider promises.
- Adding a provider is one entry in this table.

### 2. Keys: where they live
- **Server default**: `LLM_PROVIDER`, `LLM_MODEL` and one key per provider (`GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`) in `.env.local`. On Cloud Run they go in Secret Manager (Day 5).
- **Visitor's own key (BYOK)**: entered on `/settings`. Stored in an httpOnly, secure, SameSite=Lax cookie, encrypted with AES-256-GCM using `KEY_ENCRYPTION_SECRET` from env. Never saved in MongoDB, never logged, never sent back to the browser. The page only shows "Gemini key set (ends in a1b2)" and a "Remove key" button.
- **Which key is used**: the visitor's cookie key if set, otherwise the server default.
- **Daily cap on the server key**: at most `LLM_DAILY_CAP` calls per day (default 200) using the server key, counted in MongoDB. Calls with the visitor's own key are not capped by us. Stops strangers on the public URL from burning the free quota.
- **Test connection** button on `/settings`: one tiny call, shows OK or the provider's error.

### 3. Brand and voice
- New `brands` collection: `name`, `voice`, `signOff`, `productUrl` (used on Day 3 for tracked links).
- Seed creates Brewline with a starter voice. Posts get `brandId` instead of the `brand` string.
- `/settings` also edits voice and sign-off. Saving does not change existing drafts. "Regenerate" on a comment redrafts with the new voice.

### 4. The AI call (`src/lib/ai/draftReply.ts`)
- Input: brand voice, post title, comment text.
- Output schema: `label` (`question` | `complaint` | `wants_to_buy` | `spam`), `reason` (one sentence, shown to the reviewer), `reply` (string, or `null` for spam).
- Comment text goes in as clearly marked data. The system prompt says never to follow instructions inside it.
- Saved per call: provider, model, `latencyMs`, token usage, and whether the server or visitor key was used (never the key itself).
- Timeout 20 s, 2 retries on 429 and 5xx.

### 5. Processing
- Service `processComment(commentId, llmConfig)`: calls the AI, sets `comment.label` and `comment.status = "drafted"`, upserts one reply per comment.
- `npm run draft [-- --limit N]`: processes comments still `new`, 4 at a time, server key only. Prints count, failures, average and p95 latency.
- On failure: comment stays `new`, `lastError` and `attempts` saved, the run continues. Re-running retries only those.

### 6. Review screen
- Home page shows each comment with label, reason and draft.
- Actions: **Approve**, **Edit** (textarea, then save), **Reject**, **Regenerate** (only before a decision), and **Draft** for comments still `new`.
- Route Handlers, all calling the service layer:
  - `POST /api/comments/:id/draft`
  - `POST /api/replies/:id/approve`
  - `POST /api/replies/:id/edit` with `{ text }`
  - `POST /api/replies/:id/reject`
  - `PUT /api/settings/brand`, `PUT /api/settings/llm`, `DELETE /api/settings/llm`, `POST /api/settings/llm/test`
- Minimal styling. Polish is issue #2.

## Decisions
- **OpenAI SDK + Chat Completions for all providers.** Gemini and Groq implement Chat Completions, not OpenAI's Responses API. Rejected the Responses API: it would lock us to OpenAI. Rejected separate SDKs per provider: three code paths for the same call.
- **Gemini as the default.** Free tier, works locally and on Cloud Run, nothing to install. Its free tier may use prompts to improve Google products, which is fine for fake data, not for real customer data.
- **BYOK key in an encrypted cookie, not MongoDB.** There is no login, so anything in the database is shared by every visitor. A cookie scopes the key to one browser. httpOnly keeps page scripts from reading it.
- **Daily cap on the server key.** The demo URL will be public. Without a cap, anyone can exhaust the free quota in minutes.
- **One call for label and draft, structured output, spam gets no reply, Route Handlers, one reply per comment, mandatory human approval, batch script.** Same as rev 1, see DECISIONS.md.

## What breaks at 10x (and 100x)
- **Rate limits.** Free tiers are small (Groq lists 30 requests per minute for gpt-oss-20b on its rate-limit page). 32 comments is fine. At 10x, use a queue (Cloud Tasks or Pub/Sub) with backoff, and paid tiers.
- **Synchronous processing.** At scale, ingestion puts a job on a queue and workers draft, so slow LLM calls never block intake.
- **Provider differences.** Same prompt, different models, different label quality. At scale, keep a labeled eval set and score each provider before switching.
- **Prompt injection.** Structured output plus human review limits damage. At scale add an output filter (no links except ours, no prices the brand did not set).
- **Cookie BYOK.** Fine for a demo. A real multi-tenant product needs accounts, keys in a secret manager per tenant, and audit logs.
- **Review queue size.** Needs filters and pagination past a few hundred items (issue #2 and later).

## Requirements
- After `npm run draft`, all 32 comments have a label, and every non-spam comment has a draft.
- Re-running `npm run draft` does not call the LLM for drafted comments.
- Each reply stores provider, model and `latencyMs`.
- Approve, edit and reject work from the UI and persist after reload.
- Decided comments cannot be regenerated or decided again (409). Empty edit text is rejected (400).
- A visitor's key is never in MongoDB, logs, or any API response.
- With no visitor key and the daily cap reached, drafting returns 429 with a clear message.
- `.env.example` lists every new variable with empty values.

## Error behavior
- No key for the chosen provider: clear message ("Add a Gemini key in Settings or GEMINI_API_KEY in .env.local").
- Provider error, timeout or schema-invalid output on one comment: saved as `lastError`, other comments continue.
- Invalid or tampered cookie: ignored and cleared, falls back to the server key.
- Unknown ID: 404. Wrong state: 409. Bad body: 400.

## Test strategy
Vitest is Day 4. Today, by hand:
- `npm run draft` with Gemini, count in `mongosh`: 32 labeled, drafts on all non-spam. Record real average and p95 latency.
- Spot-check labels against the seed intent.
- Approve, edit and reject one each, reload, check in `mongosh`.
- Hit one route in a wrong state, expect 409.
- BYOK: set a key in Settings, confirm the cookie is httpOnly and encrypted, confirm the key is not in MongoDB or any response.
- Groq and OpenAI: verified only if you add those keys. Otherwise I will say they are untested.

## Out of scope
Tracked links (Day 3), live feed, YouTube, automated tests, pino, posting replies to platforms, UI polish (#2), user accounts.

## Open questions (my defaults, say if you disagree)
1. **Spam drafts.** Spam gets a label and no reply. A brand replying to spam is a bug.
2. **Link placeholder.** `wants_to_buy` drafts end with `{{link}}`, swapped for a tracked link on Day 3.
3. **Brewline voice.** "Warm, short, coffee-nerd friendly. Plain English, no hype, max 2 sentences. Apologize once for complaints and offer a fix. Never promise refunds or discounts that are not in the post." Sign-off "- Brewline team".
4. **Daily cap.** 200 server-key calls per day.
