# Deploy

The live demo runs on **Vercel** (Hobby plan, free) with **MongoDB Atlas M0**
(free): https://comment-reply-agent.vercel.app. Cloud Run is the containerized
alternative, below. Google Cloud asked for a US$30 prepayment before billing
would start, so the demo went to Vercel; the `Dockerfile` works for both
Cloud Run and any other container host.

## Vercel (live)

Vercel builds the repo as a Next.js app (it ignores the `Dockerfile`) and
redeploys on every push to `main`.

**Atlas:** a separate Atlas project with one M0 cluster, a database user, and
Network Access `0.0.0.0/0` (Vercel has no fixed outbound IP). The connection
string has the database name in the path:
`mongodb+srv://USER:PASS@cluster0.xxxx.mongodb.net/comment-reply-agent?retryWrites=true&w=majority`.

**Environment variables** (Project → Settings → Environment Variables,
Production):

| Name | Value |
| --- | --- |
| `MONGODB_URI` | the Atlas string above |
| `APP_BASE_URL` | `https://comment-reply-agent.vercel.app` (no trailing slash) |
| `LLM_PROVIDER` | `groq` |
| `GROQ_API_KEY` | server key |
| `LLM_DAILY_CAP` | `200` |
| `KEY_ENCRYPTION_SECRET` | random, `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` |
| `JOB_SECRET` | random, same command |

`APP_BASE_URL` must match the production domain Vercel shows. If it does not,
replies with a tracked link cannot be approved (409), by design. After changing
any variable, redeploy for it to apply.

**Seed and draft** from your machine, with only this terminal pointed at Atlas
(so `.env.local` and the local dev server stay on Docker Mongo):

```powershell
$env:MONGODB_URI='mongodb+srv://...'
npm.cmd run seed
npm.cmd run draft
```

Then set the brand's **Product URL** in Settings on the live site (the demo
uses `https://comment-reply-agent.vercel.app/sandbox`). Tracked links keep the
URL they were created with, so set it before approving buy replies.

**Limits on the free plan:**

- Live updates: the comment stream ends every 4 minutes and the browser
  reconnects, so the header briefly shows "Reconnecting".
- Background job: Vercel Hobby cron runs at most daily. New sandbox comments
  are drafted as they arrive without it. For retries and YouTube import, an
  outside scheduler (for example cron-job.org) can `POST /api/jobs/tick` every
  minute with the `x-job-secret: <JOB_SECRET>` header. See "YouTube on the
  live demo" below.

## YouTube on the live demo

The owner connects their channel from **Settings → YouTube** on the live site.
New comments from every video on the channel come into the inbox within a
minute: the open inbox checks YouTube every minute, and the every-minute job
covers the time nobody has it open,
and approved replies post back to YouTube. Visitors can read those comments
and drafts, but only the signed-in owner can approve them, since approving
posts as the real channel (`src/lib/owner.ts`). The sandbox post stays open
to everyone.

**Google Cloud, once** (project `comment-agent-516711`, no billing needed):

1. Enable the **YouTube Data API v3**.
2. Open **OAuth consent screen**. Choose External, keep it in Testing, and add
   your Google account as a test user.
3. Open **Credentials** and create an **OAuth client ID** of type
   **Web application**.
4. Add these two authorized redirect URIs:
   - `https://comment-reply-agent.vercel.app/api/youtube/callback`
   - `http://localhost:3000/api/youtube/callback`
5. Copy the client id and client secret.

**Vercel** (Production variables), then redeploy:

| Name | Value |
| --- | --- |
| `GOOGLE_OAUTH_CLIENT_ID` | from step 5 |
| `GOOGLE_OAUTH_CLIENT_SECRET` | from step 5 |
| `YOUTUBE_API_KEY` | an API key restricted to the YouTube Data API v3 |
| `OWNER_SECRET` | random, at least 16 characters |

The callback URL is built from `APP_BASE_URL`, so it must match the first
redirect URI exactly.

**Connect:**

1. Open **Settings** on the live site and sign in as the channel owner.
2. Click **Connect YouTube** and approve on Google's page. You land back on
   Settings with the channel name shown.
3. Click **Import now** to pull comments at once instead of waiting.

**Every-minute job:** on cron-job.org, create a job that runs every minute.

- URL: `https://comment-reply-agent.vercel.app/api/jobs/tick`
- Method: `POST`
- Header: `x-job-secret` with the value of `JOB_SECRET`

The job checks the channel every minute (shared with any open inbox, so it
is one import per minute in total) and retries failed drafts and posts. Approving a reply posts it about 10 seconds later, after the undo
window, without waiting for the job.

**Token expiry:** while the consent screen is in Testing mode, Google expires
the login after 7 days. Imports and posting then fail with `invalid_grant`.
Click **Disconnect**, then **Connect YouTube** again.

The older setup still works as a fallback: `npm run youtube:connect` with a
Desktop OAuth client writes `YOUTUBE_REFRESH_TOKEN` and `YOUTUBE_CHANNEL_ID`,
and `YOUTUBE_WATCH_VIDEO_IDS` imports single videos. A channel connected in
Settings wins over the env vars.

## Cloud Run (alternative)

The app runs as one Cloud Run service built from the `Dockerfile` (Next.js
standalone output, port 8080). MongoDB is Atlas. Nothing secret is in the
image: every setting below is set on the service. Billing must be on for the
project. Cap cost with `--max-instances 1` and a budget alert: an inbox tab
left open keeps an instance busy through the live-update stream.

### 1. One-time setup

```sh
gcloud auth login
gcloud config set project PROJECT_ID
gcloud services enable run.googleapis.com cloudbuild.googleapis.com \
  artifactregistry.googleapis.com secretmanager.googleapis.com
```

Atlas: create a free cluster, a database user, and allow access from
`0.0.0.0/0` (Cloud Run has no fixed outbound IP). Copy the connection string,
with the database name `comment-reply-agent` in the path.

### 2. Work out APP_BASE_URL before the first deploy

Tracked links in posted replies are `APP_BASE_URL/r/<code>`, so this must be
the public address. Cloud Run's address is predictable:

```sh
SERVICE=comment-reply-agent
REGION=us-central1
PROJECT_NUMBER=$(gcloud projects describe "$(gcloud config get-value project)" --format='value(projectNumber)')
APP_BASE_URL="https://${SERVICE}-${PROJECT_NUMBER}.${REGION}.run.app"
echo "$APP_BASE_URL"
```

No trailing slash needed (it is stripped). If you later put a custom domain in
front, change `APP_BASE_URL` to that domain. Links already sent keep working on
the old address as long as it still serves the app.

With `APP_BASE_URL` missing or pointing at localhost, the deployed app refuses
to approve a reply that contains a link (409, with the reason), so no
localhost link can reach a real comment.

### 3. Secrets

```sh
printf '%s' 'mongodb+srv://...'          | gcloud secrets create mongodb-uri --data-file=-
printf '%s' "$(openssl rand -base64 32)" | gcloud secrets create key-encryption-secret --data-file=-
printf '%s' "$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=')" | gcloud secrets create job-secret --data-file=-
printf '%s' 'GROQ_KEY'                   | gcloud secrets create groq-api-key --data-file=-
# Optional, for YouTube import and posting:
# youtube-api-key, google-oauth-client-secret, youtube-refresh-token
```

Let the service read them (the default compute service account):

```sh
SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"
for s in mongodb-uri key-encryption-secret job-secret groq-api-key; do
  gcloud secrets add-iam-policy-binding "$s" --member="serviceAccount:$SA" --role=roles/secretmanager.secretAccessor
done
```

### 4. Deploy

From the repo root (Cloud Build builds the `Dockerfile`):

```sh
gcloud run deploy "$SERVICE" --source . --region "$REGION" --allow-unauthenticated \
  --max-instances 1 \
  --set-env-vars "APP_BASE_URL=${APP_BASE_URL},LLM_PROVIDER=groq,LOG_LEVEL=info" \
  --set-secrets "MONGODB_URI=mongodb-uri:latest,KEY_ENCRYPTION_SECRET=key-encryption-secret:latest,JOB_SECRET=job-secret:latest,GROQ_API_KEY=groq-api-key:latest"
```

Check the printed Service URL matches `APP_BASE_URL`. If it does not, fix it
without a rebuild:

```sh
gcloud run services update "$SERVICE" --region "$REGION" --update-env-vars "APP_BASE_URL=https://the-printed-url"
```

### 5. Seed and check

Seed Atlas once from your machine:

```sh
MONGODB_URI='mongodb+srv://...' npm run seed
```

Then open `APP_BASE_URL`, approve a buyer reply, open its tracked link, and
confirm the Report counts the click.

### Env vars on the service

| Name | How | Notes |
| --- | --- | --- |
| `APP_BASE_URL` | env var | Public address. Required for tracked links. |
| `MONGODB_URI` | secret | Atlas connection string. |
| `KEY_ENCRYPTION_SECRET` | secret | Encrypts visitors' own API keys. |
| `JOB_SECRET` | secret | Header secret for `POST /api/jobs/tick`. |
| `LLM_PROVIDER`, `LLM_MODEL`, `LLM_DAILY_CAP` | env var | Defaults are fine. |
| `GROQ_API_KEY` / `GEMINI_API_KEY` / `OPENAI_API_KEY` | secret | Only the one for `LLM_PROVIDER`. |
| `YOUTUBE_*`, `GOOGLE_OAUTH_*` | secret / env var | Only for YouTube import and posting. |

`PORT` and `HOSTNAME` are set by the image and Cloud Run; leave them alone.
