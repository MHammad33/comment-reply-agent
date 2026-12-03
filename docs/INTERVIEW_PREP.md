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

## AI and LLM providers

### You were asked for OpenAI experience. Why does this run on Gemini?

**Short answer**
"The code is written against the OpenAI API. I used the `openai` SDK with Chat Completions and structured output. Gemini and Groq expose the same API, so during the build I pointed it at Gemini's free tier to keep costs at zero. Switching to OpenAI is three environment variables, no code change."

**Follow-up: why Chat Completions and not the newer Responses API?**
"Responses is OpenAI-only. Gemini and Groq implement Chat Completions. Portability was worth more to me than Responses-only features for a single structured call. If I needed OpenAI's built-in tools or stateful conversations, I'd switch and add a small adapter per provider."

**Follow-up: different providers, different quality?**
"Yes. Every response is validated with zod no matter what the provider promises. Before switching providers in production, I'd run a small labeled eval set and compare accuracy and latency."

### How do you handle users' API keys with no login?

**Short answer**
"Without accounts, anything in the database is shared by every visitor. So a visitor's key lives only in their own browser, in an httpOnly cookie encrypted with AES-256-GCM. It never touches MongoDB, never gets logged and never goes back to the browser. The settings page only shows the last 4 characters."

**Follow-up: what about the server's own key on a public URL?**
"A daily cap on calls made with the server key, counted in MongoDB. Otherwise anyone could burn the free quota in a few minutes."

**Honest limit**
"The key still passes through my server, because my server calls the provider. With real accounts I'd store per-user keys in a secret manager with audit logs."

### Why one call for label and reply?

**Short answer**
"Half the calls and half the latency. Structured output with an enum guarantees the label is always one of four values. The tradeoff is I can't use a cheaper model just for labeling. At high spam volume I'd split it: a cheap classifier first, and only draft for comments worth answering."

### How do you stop prompt injection in comments?

**Short answer**
"A comment is untrusted input. It goes into the prompt marked as data, and the system prompt says never to follow instructions inside it. The output is forced into a schema, so the model can't do anything except return a label and a reply. And nothing is posted without a human approving it. At scale I'd add an output filter, for example no links except ours and no prices the brand didn't set."

---

### How did you check the AI's quality? Did it hallucinate?

**Short answer**
"I wrote the 32 seed comments myself, so I knew the label I intended for each. First run: 28 of 32 labels matched. All 4 misses were purchase intent phrased as a question. I also read the drafts, and the model was inventing facts: noise levels, a kettle brand, shipping to Canada, gift wrapping. I tightened the prompt with purchase examples and a strict 'no facts you were not given' rule. Second run: every Groq label matched, but 6 of 25 drafts still invented something, including one refund promise the brand voice forbids."

**What I learned**
"A prompt fixes classification well, but it can't stop a model from filling gaps when it has no facts. The real fix is grounding: give it the brand's actual product and policy facts, and add an automatic check that flags refund, discount and shipping claims. Until then, human approval is the safety net. That's why nothing posts automatically."

**Follow-up: how would you do this at scale?**
"Keep a labeled eval set, run it on every prompt or model change, and track label accuracy plus a 'risky claim' rate. Don't ship a prompt change without the numbers."

### What did you learn about free LLM tiers?

**Short answer**
"Groq's free tier limits tokens per minute, not just requests. Each call was about 800 tokens, so 8000 tokens a minute means about 8 calls a minute. My first run hit 429s, and the SDK's automatic retries inflated latency to 12 seconds on some calls. I added pacing to the batch script. At real volume this is a queue with workers and a paid tier."

---

<!-- New sections get added as we build: Mongoose, data model, AI labeling and structured output, brand voice, human-in-the-loop, SSE vs WebSockets, link tracking, YouTube API, testing, observability, Docker and Cloud Run, what breaks at 10x. -->
