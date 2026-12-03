# Interview Prep

Questions an interviewer could ask about this project, with answers I can defend. Grouped by topic. Each answer: short version first, then details, then the honest tradeoff.
Related: [DECISIONS.md](DECISIONS.md) holds the formal decision records.

---

## Database

### Why MongoDB?

**Short answer**
"Social comments come from many platforms, and each one sends a different shape. My main workload is taking in a comment and reading it back whole, with its label and draft reply. A document store fits that with no migrations. Postgres with JSONB would also have worked. I chose MongoDB because it fits this workload, not because it's always better."

**Reasons**
1. **The shape changes by platform.** YouTube, Instagram and TikTok comments all carry different fields. In MongoDB each comment is stored as a document, so adding a new platform doesn't need a migration.
2. **Data that's read together is stored together.** The review screen needs the comment, its label and its status in one read, with no joins.
3. **Most writes add new records.** Comments, clicks and AI results come in all the time. Edits and multi-table transactions are rare.
4. **The dashboard is covered.** Grouping clicks by post and by label is one aggregation pipeline. To avoid joins, each click keeps its own copy of `postId` and `label`.
5. **Operations stay simple.** The Atlas free tier works with Cloud Run, and change streams are an option for real-time updates later.

**What I give up (say this before they ask)**
- **No schema enforced by the database.** Mongoose enforces it in the app.
- **Weaker joins.** `$lookup` is clumsier than SQL. That matters for revenue attribution, which connects clicks, orders, campaigns and customers.
- **Transactions.** Multi-document transactions exist but are more awkward than in Postgres.

**When I'd switch**
"If attribution reporting became the main workload, with many joins across orders and campaigns, I'd move to Postgres. Or I'd keep MongoDB for taking in comments and send events to a warehouse like BigQuery for analytics."

**If they ask "did you just pick it because it was in the stack?"**
Be honest: "It was in my stack, and I checked it against Postgres for this workload. Here's where Postgres would win." Interviewers trust that more than a story where MongoDB was clearly the best choice.

### Why is the Mongoose connection cached on `globalThis`?

**Short answer**
"So each Node process opens one connection pool and reuses it. Without that, Next.js dev hot reload re-runs the module on every change and opens a new pool each time, until Mongo runs out of connections."

**Follow-up: what about production on Cloud Run?**
One pool per container instance. If Cloud Run scales to 50 instances with `maxPoolSize: 10`, that is up to 500 connections, which can hit Atlas tier limits. So keep the pool small, cap max instances, or put a proxy or the Data API in front.

### Why does `clicks` copy `postId` and `label` from the link?

**Short answer**
"The dashboard asks 'clicks by post' and 'clicks by label'. If those fields live on the click, that is one `$group` on one collection. Without them I'd need a `$lookup` to links for every click, which gets slow as clicks grow. It's denormalization: I trade a little storage and the rule that a link's label never changes, for fast reads."

**Tradeoff**
If a label could change after a link was created, the copies would go stale. Here it can't: the link is created for a `wants_to_buy` reply and stays that way.

### Why a unique index on `(platform, externalId)`?

**Short answer**
"Idempotent ingestion. When I pull comments from YouTube again, the same comment has the same ID, so the database rejects the duplicate. Retries and re-imports are safe, which matters for any webhook or polling pipeline that can deliver the same event twice."

### Why MongoDB in Docker locally instead of Atlas from day one?

**Short answer**
"Local dev should be offline, free and resettable. Anyone who clones the repo runs `docker compose up -d` and gets the same database. Atlas is only for the deployed app, and the only change is `MONGODB_URI`."

---

## Next.js

### How does the page read from the database? Why not an API route?

**Short answer**
"It's a server component, so it can call the database directly on the server, and no credentials go to the browser. It goes through a small data layer, `listComments()`, so the page never touches Mongoose. The API routes I add later and the tests call the same function. An API route today would only add an extra HTTP hop."

**Next.js 16 detail (shows you know the current version)**
Next 16 turns on Cache Components by default. Anything uncached, like a database query, has to sit inside `<Suspense>`, and I call `await connection()` so it runs per request and is never frozen at build time. The build shows the route as partial prerender: a static shell plus streamed data.

---

<!-- New sections get added as we build: Mongoose, data model, AI labeling and structured output, brand voice, human-in-the-loop, SSE vs WebSockets, link tracking, YouTube API, testing, observability, Docker and Cloud Run, what breaks at 10x. -->
