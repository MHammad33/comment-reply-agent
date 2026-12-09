# Comment Reply Agent

An AI inbox that answers a brand's social comments, with a person approving every reply.

**Live demo:** https://comment-reply-agent.vercel.app

Comment sections are full of buyers asking "where can I get this?" and "do you ship to Canada?". Nobody answers them fast, so the sale is lost. This app pulls the comments in, sorts them, drafts a reply in the brand's voice, and posts it once a person approves. Then it shows what those replies earned.

The demo brand is the product itself: Comment Reply Agent answers comments about Comment Reply Agent. Its brand facts describe what is built and what is not, so a reply never promises a feature that doesn't exist.

## Try it in 2 minutes

Open the [live app](https://comment-reply-agent.vercel.app). A 2-minute walkthrough starts on your first visit and points at each step in the app. No sign-up.

**See it on real YouTube**

1. Comment on [the product video](https://www.youtube.com/watch?v=UNn1Pd66dYU) from any Google account.
2. Open the **YouTube** tab in the inbox. In about a minute your comment is there, labeled, with a reply drafted. The walkthrough asks which new comment is yours.
3. Approve the draft. The reply posts on YouTube under your comment.

Approving posts as the real channel, so a visitor can approve only the comment they picked as theirs on the walkthrough, only within 30 minutes of it arriving, and only the AI's draft as written: no editing. Everything else on YouTube is the owner's.

**Run the whole loop yourself**

1. Open the [sandbox post](https://comment-reply-agent.vercel.app/sandbox) and leave a comment as a customer. Ask where to buy, or complain.
2. Open the **Sandbox** tab in the inbox. Your comment is there, labeled, with a draft reply.
3. Approve the draft, or edit it first. The reply shows up under your comment, with a tracked link.
4. Click the link, then open **Report**. The click is counted.

The sandbox is inside the app and labeled as one. Real YouTube comments go through the same loop: the owner clicks **Connect YouTube** in Settings, and comments from every video on the channel come into the inbox.

## How it works

```mermaid
flowchart LR
    YT[YouTube video] -->|checked every minute| DB[(MongoDB Atlas)]
    SB[Sandbox post] -->|new comment| DB
    DB --> Q[Drafting queue]
    Q -->|one structured call| LLM[LLM: Groq / Gemini / OpenAI]
    LLM -->|label + reply| DB
    DB -->|SSE live feed| IN[Inbox]
    IN -->|approve / edit / reject| P[Posting queue]
    P -->|comments.insert| YT
    P --> SB
    SB -.->|/r/slug, 302| SHOP[Product page]
    SHOP -.->|human clicks| RP[Report]
```

1. **Comment arrives.** The sandbox writes it directly. YouTube comments are imported by a background job.
2. **Sorted and drafted.** One LLM call returns a label (buyer, complaint, question, spam, other) and a reply in the brand's voice. The prompt allows only facts from the brand's Settings. Replies with risky claims get flagged.
3. **Human approves.** Buyers first, then complaints, then questions. Spam is hidden. Keyboard review and undo are built in.
4. **Reply posted.** A buyer reply gets a tracked short link at approval time.
5. **Value measured.** The Report shows replies sent, median time to reply, clicks from replies, and the share approved without edits.

## Stack

- **Next.js 16** (App Router, React 19, TypeScript, Tailwind 4) for the UI and the API routes.
- **MongoDB** with Mongoose. Docker locally, Atlas M0 in production.
- **OpenAI SDK** on the Chat Completions format, so Gemini, Groq and OpenAI are one client with a different base URL. A `fake` provider runs everything offline.
- **YouTube Data API v3** to import comments and post replies (owner OAuth).
- **pino** for structured JSON logs. **zod** to validate every LLM response.
- **Vitest** for unit tests and integration tests against a real Mongo database.
- **Vercel** hosts the live demo. A `Dockerfile` (Next.js standalone output) is ready for Cloud Run.

## Decisions and tradeoffs

Each one has its full reasoning in [docs/DECISIONS.md](docs/DECISIONS.md).

- **MongoDB, not Postgres.** Every platform returns a differently shaped comment. Documents take them with no migration. If reporting with many joins becomes the main workload, I'd move to Postgres or add a warehouse.
- **One LLM call for label and draft.** Half the calls and one latency number per comment. The cost is that labeling and drafting can't use different models.
- **Bring your own key.** The live app has no accounts. A visitor's key is encrypted (AES-256-GCM) into an httpOnly cookie, never stored or logged. Without one, the server key runs with a daily cap of 200 calls.
- **Live feed is SSE that polls Mongo every 2 s.** It works across instances and on a single-node local Mongo. Change streams scale better; I'd switch past about 100 open tabs.
- **Queues are Mongo documents with leases.** Claiming a job is one atomic `findOneAndUpdate`, so two workers never draft or post the same reply. A reply is posted at most once, even with retries or a double click.
- **Tracked links are made at approval, with a 302.** No orphan links from rejected drafts, and browsers don't cache the redirect. Link-preview bots (Slackbot, LinkedInBot, curl) are stored but not counted.
- **YouTube login is an owner script, not a button.** A public "Connect YouTube" button with no accounts would let any visitor connect a channel.
- **Vercel instead of Cloud Run.** Google Cloud asked for a US$30 prepayment before billing would start. The Docker image and the Cloud Run steps are in [docs/DEPLOY.md](docs/DEPLOY.md).

## How I built it

Built in 5 days (Dec 3 to 7) with Claude Code. The AI writes most of the code. I design each step, check the result against real data, and decide what ships.

Each day followed the same loop:
1. **Design first.** A written design doc with a "done when" line. See `docs/day-1-foundation/design.md` to `docs/day-6-posting-report/`.
2. **One issue, one branch, one PR.** 21 merged PRs, from #3 (foundation) to #29 (walkthrough fixes).
3. **Real data, not just tests.** Every day ended with a run against real comments or a real YouTube video.
4. **A second AI checks the first.** A separate AI review agent reviewed the work before merge. On Day 3 it found 6 issues, and all 6 were fixed before merging.

### Where it went wrong, and how I caught it
- **The reply model invented facts.** In one run, 6 of 25 drafts made up product facts, including a refund promise the brand forbids. A better prompt did not fix it. So nothing posts without human approval, replies only use facts from the brand's Settings, and risky claims get flagged.
- **A silent import bug.** Re-importing a YouTube video reset the timestamp on every stored comment. Tests did not catch it; a real YouTube check did. I wrote a test that failed first, then fixed it. After the fix, all 54 comments kept their timestamps.
- **Rate-limit waits were timed wrong.** Groq said "try again in 1 s" after about 7 s of SDK retries, so the saved wait had already expired. Found in a real run and fixed.

Full day-by-day notes: [BUILD_LOG.md](BUILD_LOG.md)

## Run it locally

You need Node 24 and Docker.

1. Start MongoDB.

   ```powershell
   docker compose up -d
   ```

2. Install the dependencies.

   ```powershell
   npm install
   ```

3. Copy `.env.example` to `.env.local`. Set `LLM_PROVIDER=fake` to run with no API key.
4. Load the demo data.

   ```powershell
   npm run seed
   ```

5. Start the app.

   ```powershell
   npm run dev
   ```

6. Open http://localhost:3000.

Other scripts:

| Script | What it does |
| --- | --- |
| `npm run draft` | Drafts every comment that is waiting. |
| `npm run simulate` | Adds new fake comments, to watch the live feed. |
| `npm run worker` | Runs the background job (import, post, draft) every 60 s. |
| `npm run import:youtube` | Imports comments from one YouTube video. |
| `npm run youtube:connect` | Older owner login through env vars. Connect YouTube in Settings replaces it. |
| `npm test` | Unit and integration tests. Integration tests use a database whose name ends in `-test`. |

## Not in v1

- **Accounts and several brands.** A login, and a brand id on every record and query.
- **Instagram and TikTok.** New platform adapters, once their app reviews pass.
- **Sales, not only clicks.** A Shopify connection that matches orders to tracked links.
- **Fully automatic replies.** Only for safe labels, and only once the approved-without-edits rate is above about 70%.

## More docs

- [PRODUCT.md](PRODUCT.md): who it's for, the loop, the business model.
- [docs/DECISIONS.md](docs/DECISIONS.md): the decision log.
- [docs/DEPLOY.md](docs/DEPLOY.md): Vercel and Cloud Run.
- [BUILD_LOG.md](BUILD_LOG.md) and the `docs/day-*` folders: how it was built, day by day.
