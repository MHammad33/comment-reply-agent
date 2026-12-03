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
