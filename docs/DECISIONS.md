# Decision Log

One entry per decision that someone could reasonably ask "why?" about. Newest at the bottom.
Status: Proposed, Accepted, Superseded (link the replacement).

Format:
- **Context**: the problem and the constraints.
- **Decision**: what we chose.
- **Alternatives**: what we rejected and why.
- **Consequences**: what we gain, what we give up, and what would make us revisit it.

---

## D-001: MongoDB as the primary database

- Date: 2026-12-03 (Day 1)
- Status: Accepted

**Context**
The app stores social comments, AI labels, reply drafts, tracked links and clicks. Comments will come from more than one source (fake seed data now, YouTube on Day 4, and in a real product Instagram, TikTok and others). Each platform returns a differently shaped payload. Most reads are "one comment with its label and draft". The dashboard needs click counts grouped by post and by label.

**Decision**
MongoDB (local in Docker, Atlas in production).

**Alternatives**
- PostgreSQL. Strong at relational reporting and joins, which suits revenue attribution. Rejected for this project because every new platform would need a migration or a JSONB column, and the core workload is "ingest a document, read it back whole", not joins. Postgres with JSONB would also have worked; this is a fit call, not a hard rule.
- DynamoDB or Firestore. Cheap at scale, but locked to one cloud and weak at the ad hoc aggregations the dashboard needs.

**Consequences**
- Gain: platform payloads fit as documents with no migrations. Data read together (comment, label, status) is stored together. Aggregation pipeline covers the dashboard. Atlas free tier runs next to Cloud Run. Change streams are an option for the real-time feed later.
- Give up: no enforced schema in the database, so Mongoose enforces it in the app. Cross-collection joins (`$lookup`) are weaker than SQL, so clicks copy `postId` and `label` to avoid them. Multi-document transactions exist but are more awkward than in Postgres.
- Revisit if: reporting and attribution become the main workload (many joins across orders, campaigns, customers). Then Postgres, or Mongo for ingest plus a warehouse for analytics.

---

## D-002: Mongoose instead of the native driver

- Date: 2026-12-03 (Day 1)
- Status: Accepted

**Context**
MongoDB does not enforce a schema. We want typed models and validation without much code.

**Decision**
Mongoose, with one cached connection per Node process.

**Alternatives**
- Native driver plus zod: more control and slightly faster, but more boilerplate for the same safety.

**Consequences**
Validation and types for free. Small overhead per query. The connection must be cached or Next.js hot reload opens a new one on every change.

---

## D-003: Local MongoDB in Docker, Atlas only for deploy

- Date: 2026-12-03 (Day 1)
- Status: Accepted

**Context**
No `mongod` installed locally. Docker is available.

**Decision**
`docker-compose.yml` with `mongo:7` for local dev. Atlas on Day 5. Only `MONGODB_URI` changes.

**Alternatives**
- Atlas from Day 1: shared remote DB makes seeding and tests slower and riskier.
- Installing MongoDB natively: works, but not reproducible for anyone cloning the repo.

**Consequences**
Offline, free, resettable. Anyone cloning runs one command. Single node, not a replica set, so change streams would need extra config if we pick them for SSE on Day 3.

---

## D-004: Page reads a data layer directly (no API route yet)

- Date: 2026-12-03 (Day 1)
- Status: Accepted

**Context**
Day 1 needs one page that lists comments.

**Decision**
A server component calls `src/lib/comments.ts`. The page never touches Mongoose directly.

**Alternatives**
- API route plus client fetch: an extra HTTP hop for no gain today.

**Consequences**
Less code now. API routes on Day 3 and 4 reuse the same data layer, and tests target that layer.

---

## D-005: One LLM client for Gemini, Groq and OpenAI via the Chat Completions format

- Date: 2026-12-03 (Day 2)
- Status: Accepted

**Context**
Paid OpenAI usage should be avoided during the build, but the product should still run on OpenAI later. Gemini and Groq both offer free tiers and an OpenAI-compatible endpoint.

**Decision**
Use the `openai` npm package against the Chat Completions API. A provider is a base URL, a key and a model. Default provider: Gemini.

**Alternatives**
- OpenAI Responses API: OpenAI's recommended API for new projects, but Gemini and Groq do not implement it, so it would lock us to OpenAI.
- A separate SDK per provider, or a wrapper library: more code paths or another dependency for the same single call.
- Local Ollama: free and private, but cannot run on Cloud Run cheaply, so the deployed demo would need a second provider anyway.

**Consequences**
- Gain: switching provider is config, not code. Zero cost during the build.
- Give up: Responses-only OpenAI features. Gemini's compat layer is marked beta. Each provider's structured output differs slightly, so every response is validated with zod in our code.
- Revisit if: we need provider-specific features (prompt caching controls, tools) badly enough to justify per-provider adapters.

---

## D-006: Bring your own key, stored in an encrypted httpOnly cookie

- Date: 2026-12-03 (Day 2)
- Status: Accepted

**Context**
The deployed demo is public and has no login. Visitors should be able to use their own key, and must never use or see someone else's.

**Decision**
A visitor's key is encrypted with AES-256-GCM and stored in an httpOnly, secure, SameSite=Lax cookie. It is never stored in MongoDB, never logged and never returned to the browser. Without a visitor key, the server's own key is used, with a daily call cap.

**Alternatives**
- Keys in MongoDB: shared by every visitor because there are no accounts. Rejected.
- Key in browser localStorage: readable by any script on the page, and still sent to the server on each call.
- Server key only: simplest, but strangers can burn the free quota and reviewers cannot try their own provider.

**Consequences**
- Gain: keys are scoped to one browser, no account system needed.
- Give up: the key still passes through our server on each call (unavoidable, the server calls the provider). Clearing cookies loses the key.
- Revisit if: we add user accounts. Then store per-user keys in a secret manager with audit logs.

---

## D-007: One structured call for label and draft

- Date: 2026-12-03 (Day 2)
- Status: Accepted

**Context**
Each comment needs a label and, unless spam, a reply in the brand's voice.

**Decision**
One call returns `{ label, reason, reply }` against a JSON schema. Spam returns `reply: null`.

**Alternatives**
- Two calls (classify, then draft): better control and a cheaper model for labels, but double the latency and calls.
- Free-text output parsed with regex: brittle, fails silently.

**Consequences**
- Gain: one latency number per comment, half the calls, guaranteed valid labels.
- Give up: cannot tune labeling and drafting separately.
- Revisit if: label accuracy needs a different model from drafting, or spam volume makes drafting calls wasteful.

---

## D-008: A fake LLM provider for development and tests

- Date: 2026-12-03 (Day 2)
- Status: Accepted

**Context**
The Gemini key arrives later. Day 4 tests must never call a real model.

**Decision**
A `fake` provider behind the same interface. It labels with keyword rules and returns canned replies. No network, no key.

**Alternatives**
- Mock the OpenAI SDK inside each test only: works for tests, but cannot drive the UI by hand.
- Wait for the key: blocks building and checking the flow.

**Consequences**
- Gain: the whole flow runs offline, and tests are fast and free.
- Give up: fake labels say nothing about real quality. Replies record `provider: "fake"`, and real numbers come only from real providers.

---

## D-009: Live feed is SSE that polls MongoDB, not change streams

- Date: 2026-12-03 (Day 3)
- Status: Accepted

**Context**
The review page must show new and changed comments without a reload. Writers are the API, `npm run draft`, `npm run simulate`, and later several Cloud Run instances. Local MongoDB is a single node (D-003).

**Decision**
`GET /api/comments/stream` is a Server-Sent Events route. Every 2 s it queries comments with `updatedAt` from 5 s before a cursor (indexed) and sends the ids it has not sent yet. The 5 s lookback is needed because `updatedAt` is stamped by the writer before the write lands: with several writers, a change stamped earlier can appear after a later one was already sent. The cursor is the SSE event id, so a reconnecting browser resumes from `Last-Event-ID`, clamped to at most 10 minutes back. Errors go out as `event: server-error`, since `error` clashes with `EventSource`'s own event. The server ends each stream after 4 minutes, and the browser reconnects. The page calls `router.refresh()` on events.

**Alternatives**
- Change streams: need a replica set, so local Docker would need `--replSet` and an init step. Better at scale.
- In-memory event bus: misses writes from scripts and other instances.
- WebSockets: two-way, more setup, and nothing goes browser to server here.

**Consequences**
Works the same locally, on Atlas and across instances. Costs up to 2 s of delay and one small query per open tab every 2 s. A write that lands more than 5 s after its timestamp (or a writer whose clock is more than 5 s behind) can still be missed until the next change to that comment. Each open connection holds a Cloud Run concurrency slot. Revisit past about 100 open tabs: one change stream per instance, fanned out to its connections.

---

## D-010: Tracked links are created when a reply is approved

- Date: 2026-12-03 (Day 3)
- Status: Accepted

**Context**
`wants_to_buy` drafts contain `{{link}}`. Clicks must be attributed to the post and label of the reply that carried the link.

**Decision**
On approve or edit, if the final text has `{{link}}`, create one `Link` (unique per reply) with a random 8-character base62 slug and swap in `APP_BASE_URL/r/<slug>`. The link keeps a snapshot of the brand's product URL. With no product URL set, approval returns 409.

**Alternatives**
- Create at draft time: rejected and regenerated drafts leave unused links.
- Sequential or hashed slugs: guessable or long.
- Read the product URL at click time: links already sent would move when Settings changes.
- Base URL from the request Host header: spoofable, and scripts have no request.

**Consequences**
At most one link per reply, no orphans from rejected drafts. Drafts show a `[tracked link]` marker until approval.

---

## D-011: Redirect with 302, count humans only

- Date: 2026-12-03 (Day 3)
- Status: Accepted

**Context**
`/r/<slug>` must count each click and send the visitor on. Link previews (Slack, Facebook, WhatsApp) fetch links when they are pasted.

**Decision**
302 with `Cache-Control: no-store`. Each request stores a click with `isBot` from a list of exact crawler and script tokens such as `Slackbot`, `LinkedInBot`, `Twitterbot` and `curl/` (empty user agent counts as bot). Not broad words like "linkedin" or "bot": in-app browsers on social apps are real people, and those are the clicks that matter here. The dashboard counts only `isBot: false` and shows bot previews separately. A failed click write still redirects. Redirect targets are checked to be http(s).

**Alternatives**
- 301: browsers cache it, so repeat clicks would never be counted.
- Drop bot requests: loses the data needed to tune the list.

**Consequences**
Honest-ish counts for a demo. A user-agent list does not stop scripted fake clicks. At scale: rate limits per link and anomaly checks.
