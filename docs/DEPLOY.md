# Deploy to Cloud Run

The app runs as one Cloud Run service built from the `Dockerfile` (Next.js
standalone output, port 8080). MongoDB is Atlas. Nothing secret is in the
image: every setting below is set on the service.

## 1. One-time setup

```sh
gcloud auth login
gcloud config set project PROJECT_ID
gcloud services enable run.googleapis.com cloudbuild.googleapis.com \
  artifactregistry.googleapis.com secretmanager.googleapis.com
```

Atlas: create a free cluster, a database user, and allow access from
`0.0.0.0/0` (Cloud Run has no fixed outbound IP). Copy the connection string,
with the database name `comment-reply-agent` in the path.

## 2. Work out APP_BASE_URL before the first deploy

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

## 3. Secrets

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

## 4. Deploy

From the repo root (Cloud Build builds the `Dockerfile`):

```sh
gcloud run deploy "$SERVICE" --source . --region "$REGION" --allow-unauthenticated \
  --set-env-vars "APP_BASE_URL=${APP_BASE_URL},LLM_PROVIDER=groq,LOG_LEVEL=info" \
  --set-secrets "MONGODB_URI=mongodb-uri:latest,KEY_ENCRYPTION_SECRET=key-encryption-secret:latest,JOB_SECRET=job-secret:latest,GROQ_API_KEY=groq-api-key:latest"
```

Check the printed Service URL matches `APP_BASE_URL`. If it does not, fix it
without a rebuild:

```sh
gcloud run services update "$SERVICE" --region "$REGION" --update-env-vars "APP_BASE_URL=https://the-printed-url"
```

## 5. Seed and check

Seed Atlas once from your machine:

```sh
MONGODB_URI='mongodb+srv://...' npm run seed
```

Then open `APP_BASE_URL`, approve a buyer reply, open its tracked link, and
confirm the Report counts the click.

## Env vars on the service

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
