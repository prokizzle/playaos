# Deploying PlayaOS to Railway

## Prerequisites

- Railway account ([railway.app](https://railway.app))
- Railway CLI: `npm i -g @railway/cli`
- Authenticate: `railway login`

## Setup

1. Create project: `railway init`
2. Add Postgres: `railway add --plugin postgresql`
3. Add Redis: `railway add --plugin redis`

## Deploy Services

Each service is a separate Railway service in the same project. Railway auto-detects Dockerfiles from `railway.toml` configs.

### API Service

```bash
railway service create api
railway link --service api --directory services/api
railway up --service api
```

### Platform App

```bash
railway service create platform
railway link --service platform --directory apps/platform
railway up --service platform
```

### Portal App

```bash
railway service create portal
railway link --service portal --directory apps/portal
railway up --service portal
```

### Workers (Cron)

```bash
railway service create workers
railway link --service workers --directory services/workers
railway up --service workers
```

### Marketing (Cloudflare Pages)

Marketing deploys separately to Cloudflare Pages, not Railway.

```bash
cd apps/marketing
npx wrangler pages deploy dist --project-name playaos-marketing
```

## Environment Variables

Set these on each service via the Railway dashboard or CLI (`railway variables set KEY=VALUE --service <name>`).

### Shared (all services)

```
DATABASE_URL=${{Postgres.DATABASE_URL}}
REDIS_URL=${{Redis.REDIS_URL}}
AWS_REGION=us-east-1
LOG_LEVEL=info
```

### API Service

```
PORT=4000
COGNITO_USER_POOL_ID=
COGNITO_API_CLIENT_ID=
S3_BUCKET_UPLOADS=playaos-uploads
S3_BUCKET_ASSETS=playaos-assets
SES_FROM_EMAIL=noreply@playaos.app
SES_FROM_NAME=PlayaOS
SENTRY_DSN=
```

### Platform

```
NEXT_PUBLIC_API_URL=https://${{api.RAILWAY_PUBLIC_DOMAIN}}
COGNITO_USER_POOL_ID=
COGNITO_PLATFORM_CLIENT_ID=
NEXT_PUBLIC_SIGN_IN_URL=/login
NEXT_PUBLIC_APP_URL=https://app.playaos.app
NEXT_PUBLIC_BASE_DOMAIN=playaos.app
SENTRY_DSN=
```

### Portal

```
NEXT_PUBLIC_API_URL=https://${{api.RAILWAY_PUBLIC_DOMAIN}}
COGNITO_USER_POOL_ID=
COGNITO_PORTAL_CLIENT_ID=
NEXT_PUBLIC_SIGN_IN_URL=/login
NEXT_PUBLIC_BASE_DOMAIN=playaos.app
SENTRY_DSN=
```

### Workers

```
DATABASE_URL=${{Postgres.DATABASE_URL}}
AWS_REGION=us-east-1
SES_FROM_EMAIL=noreply@playaos.app
SES_FROM_NAME=PlayaOS
SNS_TOPIC_PUSH=
SENTRY_DSN=
```

## Custom Domains

```bash
railway domain add api.playaos.app --service api
railway domain add app.playaos.app --service platform
railway domain add *.playaos.app --service portal
```

Note: Wildcard domain (`*.playaos.app`) routes all camp subdomains to the Portal service. DNS must have a wildcard CNAME pointing to the Railway-provided domain.

## Internal Networking

Services within the same Railway project communicate via the private network:

| Service  | Internal URL                    |
|----------|---------------------------------|
| API      | `api.railway.internal:4000`     |
| Platform | `platform.railway.internal:3000`|
| Portal   | `portal.railway.internal:3000`  |
| Postgres | `${{Postgres.DATABASE_URL}}`    |
| Redis    | `${{Redis.REDIS_URL}}`          |

## Health Checks

| Service  | Endpoint  | Timeout |
|----------|-----------|---------|
| API      | `/health` | 30s     |
| Platform | `/`       | default |
| Portal   | `/login`  | default |
| Workers  | N/A (always-on process) | N/A |

## Scaling

Adjust replicas per service in the Railway dashboard or in the `railway.toml` files:

```toml
[deploy]
numReplicas = 2
```

## Troubleshooting

- **Build fails:** Ensure Dockerfiles are present in each service directory. Railway builds from the repo root with the Dockerfile path specified in `railway.toml`.
- **Service can't reach DB:** Check that `DATABASE_URL` uses the Railway internal reference (`${{Postgres.DATABASE_URL}}`).
- **Wildcard domain not working:** Verify DNS has a `*.playaos.app` CNAME record pointing to Railway's domain.
- **Workers not running cron:** Check logs with `railway logs --service workers`. The cron-runner process must stay alive.
