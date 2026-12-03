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
