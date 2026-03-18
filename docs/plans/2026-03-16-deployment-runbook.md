# PlayaOS Deployment Runbook

**Date:** 2026-03-16
**Status:** Draft
**Audience:** DevOps / platform engineers performing AWS deployments

## Prerequisites

- AWS CLI v2 configured with `playa-os` profile (`aws configure --profile playa-os`)
- Docker installed and running
- Node.js 20+ and pnpm 9+
- CDK CLI installed (`npm i -g aws-cdk`)
- Access to the PlayaOS AWS account (via IAM or SSO)
- Sentry CLI configured (for source map uploads)

## AWS Account Details

| Item | Value |
|------|-------|
| Region | `us-east-1` |
| CDK qualifier | `playaos` |
| ECR namespace | `playaos/` |
| Domain | `playaos.app` |
| Route53 hosted zone | `playaos.app` |

---

## First-Time Setup

### 1. Bootstrap CDK

CDK bootstrap provisions an S3 bucket and IAM roles for CloudFormation deployments.

```bash
cd infra/cdk
npx cdk bootstrap aws://ACCOUNT_ID/us-east-1 \
  --profile playa-os \
  --qualifier playaos
```

### 2. Create ECR Repositories

```bash
aws ecr create-repository --repository-name playaos/api --profile playa-os
aws ecr create-repository --repository-name playaos/platform --profile playa-os
aws ecr create-repository --repository-name playaos/portal --profile playa-os
```

### 3. Deploy Infrastructure

Deploy all CDK stacks in dependency order:

```bash
cd infra/cdk
npx cdk deploy --all --profile playa-os --require-approval broadening
```

Stack deployment order (CDK resolves automatically):
1. **NetworkStack** — VPC, subnets, NAT gateway, security groups
2. **DatabaseStack** — Aurora Serverless v2 cluster, DynamoDB tables
3. **AuthStack** — Cognito user pool, app clients, Lambda triggers
4. **StorageStack** — S3 buckets, CloudFront distribution
5. **ComputeStack** — ECS cluster, Fargate services, ALBs, API Gateway
6. **WorkersStack** — Lambda functions, EventBridge rules, SQS queues
7. **MonitoringStack** — CloudWatch dashboards, alarms, SNS alerts

### 4. Configure Cognito (Manual Steps)

These steps require manual configuration after the AuthStack deploys:

1. **Domain:** Set up Cognito hosted domain or custom domain (`auth.playaos.app`)
2. **Identity providers:** Configure Google and Apple OIDC federation
3. **App client settings:** Verify callback URLs for Platform and Portal
4. **Email customization:** Upload branded email templates via Custom Message Lambda trigger

### 5. Verify SES Domain

```bash
aws ses verify-domain-identity --domain playaos.app --profile playa-os
aws ses verify-domain-dkim --domain playaos.app --profile playa-os
```

Add the returned DNS records (TXT for verification, CNAME for DKIM) to Route53. Request production access (out of sandbox) via AWS Support if needed.

### 6. Seed Secrets

Store third-party API keys and credentials in Secrets Manager:

```bash
aws secretsmanager create-secret --name playaos/givebutter-webhook-secret \
  --secret-string '{"webhookSecret":"..."}' --profile playa-os

aws secretsmanager create-secret --name playaos/sentry-dsn \
  --secret-string '{"dsn":"..."}' --profile playa-os

aws secretsmanager create-secret --name playaos/resend-api-key \
  --secret-string '{"apiKey":"..."}' --profile playa-os
```

### 7. Run Initial Database Migration

```bash
# Get Aurora connection string from Secrets Manager
DB_URL=$(aws secretsmanager get-secret-value \
  --secret-id playaos/aurora-credentials \
  --query SecretString --output text --profile playa-os | jq -r '.url')

DATABASE_URL="$DB_URL" pnpm drizzle-kit push
```

### 8. Initial Service Deploy

Build and push Docker images, then deploy:

```bash
# Login to ECR
aws ecr get-login-password --profile playa-os | \
  docker login --username AWS --password-stdin ACCOUNT_ID.dkr.ecr.us-east-1.amazonaws.com

# Build and push each service
for svc in api platform portal; do
  docker build -t playaos/$svc -f services/$svc/Dockerfile . 2>/dev/null || \
  docker build -t playaos/$svc -f apps/$svc/Dockerfile .
  docker tag playaos/$svc:latest ACCOUNT_ID.dkr.ecr.us-east-1.amazonaws.com/playaos/$svc:latest
  docker push ACCOUNT_ID.dkr.ecr.us-east-1.amazonaws.com/playaos/$svc:latest
done

# Force new deployment of each ECS service
for svc in api platform portal; do
  aws ecs update-service --cluster playaos --service playaos-$svc --force-new-deployment --profile playa-os
done
```

---

## Deploying Updates

### API Service

```bash
# Build, tag, push
docker build -t playaos/api -f services/api/Dockerfile .
docker tag playaos/api:latest ACCOUNT_ID.dkr.ecr.us-east-1.amazonaws.com/playaos/api:$(git rev-parse --short HEAD)
docker tag playaos/api:latest ACCOUNT_ID.dkr.ecr.us-east-1.amazonaws.com/playaos/api:latest
docker push ACCOUNT_ID.dkr.ecr.us-east-1.amazonaws.com/playaos/api --all-tags

# Deploy
aws ecs update-service --cluster playaos --service playaos-api --force-new-deployment --profile playa-os

# Verify
aws ecs wait services-stable --cluster playaos --services playaos-api --profile playa-os
curl -sf https://api.playaos.app/health
```

### Platform App

```bash
docker build -t playaos/platform -f apps/platform/Dockerfile .
docker tag playaos/platform:latest ACCOUNT_ID.dkr.ecr.us-east-1.amazonaws.com/playaos/platform:$(git rev-parse --short HEAD)
docker tag playaos/platform:latest ACCOUNT_ID.dkr.ecr.us-east-1.amazonaws.com/playaos/platform:latest
docker push ACCOUNT_ID.dkr.ecr.us-east-1.amazonaws.com/playaos/platform --all-tags

aws ecs update-service --cluster playaos --service playaos-platform --force-new-deployment --profile playa-os
aws ecs wait services-stable --cluster playaos --services playaos-platform --profile playa-os
```

### Portal App

```bash
docker build -t playaos/portal -f apps/portal/Dockerfile .
docker tag playaos/portal:latest ACCOUNT_ID.dkr.ecr.us-east-1.amazonaws.com/playaos/portal:$(git rev-parse --short HEAD)
docker tag playaos/portal:latest ACCOUNT_ID.dkr.ecr.us-east-1.amazonaws.com/playaos/portal:latest
docker push ACCOUNT_ID.dkr.ecr.us-east-1.amazonaws.com/playaos/portal --all-tags

aws ecs update-service --cluster playaos --service playaos-portal --force-new-deployment --profile playa-os
aws ecs wait services-stable --cluster playaos --services playaos-portal --profile playa-os
```

### Marketing Site

The marketing site (Astro) deploys to S3 + CloudFront as a static build:

```bash
cd apps/marketing
pnpm build

# Sync to S3
aws s3 sync dist/ s3://playaos-marketing --delete --profile playa-os

# Invalidate CloudFront cache
DISTRIBUTION_ID=$(aws cloudfront list-distributions --profile playa-os \
  --query "DistributionList.Items[?Aliases.Items[?contains(@,'playaos.app')]].Id" --output text)
aws cloudfront create-invalidation --distribution-id "$DISTRIBUTION_ID" --paths "/*" --profile playa-os
```

### Lambda Workers

```bash
cd services/workers
pnpm build

# Package and deploy each function
for fn in cron-stale-bookings cron-application-audit cron-draft-cleanup webhook-processor email-sender; do
  cd dist/$fn
  zip -r ../../$fn.zip .
  cd ../..
  aws lambda update-function-code \
    --function-name playaos-$fn \
    --zip-file fileb://$fn.zip \
    --profile playa-os
done
```

### Infrastructure Changes

```bash
cd infra/cdk

# Preview changes
npx cdk diff --profile playa-os

# Deploy (with approval for security-sensitive changes)
npx cdk deploy --all --profile playa-os --require-approval broadening
```

---

## DNS Cutover (Vercel to AWS)

Migration from Vercel to AWS is done incrementally, one domain at a time. Each step can be independently verified and rolled back.

### Current State

All traffic routes through Vercel:
- `playaos.app` / `www.playaos.app` -> Vercel
- `app.playaos.app` -> Vercel
- `*.playaos.app` -> Vercel
- `api.playaos.app` -> N/A (new, does not exist yet on Vercel)

### Step 1: Deploy and Test on Staging Domain

Deploy all services to AWS using a staging domain (e.g., `staging.playaos.app`):

```bash
# Verify all services are healthy
curl -sf https://api-staging.playaos.app/health
curl -sf https://app-staging.playaos.app
curl -sf https://demo-staging.playaos.app  # test portal subdomain
curl -sf https://staging.playaos.app       # marketing
```

Run full E2E test suite against staging. Confirm feature parity.

### Step 2: Point API to API Gateway

```
api.playaos.app  CNAME  <api-gateway-domain>.execute-api.us-east-1.amazonaws.com
```

This is the safest first step: the API is new, no existing traffic to disrupt. Update Platform/Portal env vars to use the new API endpoint.

### Step 3: Point Platform to AWS ALB

```
app.playaos.app  CNAME  <platform-alb>.us-east-1.elb.amazonaws.com
```

Or point to CloudFront if using CloudFront for all domains:
```
app.playaos.app  CNAME  <cloudfront-distribution>.cloudfront.net
```

Verify: login, org creation, settings pages.

### Step 4: Point Portal Wildcard to AWS ALB

```
*.playaos.app  CNAME  <portal-alb>.us-east-1.elb.amazonaws.com
```

Or via CloudFront:
```
*.playaos.app  CNAME  <cloudfront-distribution>.cloudfront.net
```

This is the highest-risk step (wildcard affects all subdomains). Verify multiple camp portals.

### Step 5: Point Marketing to CloudFront

```
playaos.app      A/ALIAS  <cloudfront-distribution>.cloudfront.net
www.playaos.app  CNAME    <cloudfront-distribution>.cloudfront.net
```

### Step 6: Verify and Remove Vercel

1. Confirm all domains resolve to AWS (`dig +short <domain>`)
2. Monitor error rates in Sentry and CloudWatch for 24-48 hours
3. Remove custom domains from Vercel project settings
4. Archive or delete the Vercel project

---

## Rollback Procedures

### ECS Service Rollback

Roll back to a previous task definition revision:

```bash
# List recent task definitions
aws ecs list-task-definitions --family-prefix playaos-api --sort DESC --max-items 5 --profile playa-os

# Update service to use previous revision
aws ecs update-service \
  --cluster playaos \
  --service playaos-api \
  --task-definition playaos-api:PREVIOUS_REVISION \
  --profile playa-os

aws ecs wait services-stable --cluster playaos --services playaos-api --profile playa-os
```

### Lambda Rollback

```bash
# List versions
aws lambda list-versions-by-function --function-name playaos-webhook-processor --profile playa-os

# Point alias to previous version
aws lambda update-alias \
  --function-name playaos-webhook-processor \
  --name live \
  --function-version PREVIOUS_VERSION \
  --profile playa-os
```

### CDK / Infrastructure Rollback

```bash
# Deploy from previous known-good commit
git checkout <previous-commit>
cd infra/cdk
npx cdk deploy --all --profile playa-os
git checkout main
```

For urgent rollbacks of data-destructive changes, restore Aurora from automated snapshot:

```bash
aws rds restore-db-cluster-from-snapshot \
  --db-cluster-identifier playaos-restored \
  --snapshot-identifier <snapshot-id> \
  --profile playa-os
```

### DNS Rollback (Back to Vercel)

Point DNS records back to Vercel. DNS changes propagate within minutes (TTL permitting):

```
app.playaos.app   CNAME  cname.vercel-dns.com
*.playaos.app     CNAME  cname.vercel-dns.com
playaos.app       A      76.76.21.21
```

This is instant and is always available as a fallback during migration.

---

## Database Migrations

### Running Migrations Against Aurora

Always run migrations during low-traffic windows. Use a bastion host or SSM Session Manager since Aurora is VPC-only.

```bash
# Option 1: SSM port forwarding
aws ssm start-session \
  --target <bastion-instance-id> \
  --document-name AWS-StartPortForwardingSessionToRemoteHost \
  --parameters '{"host":["<aurora-cluster-endpoint>"],"portNumber":["5432"],"localPortNumber":["5433"]}' \
  --profile playa-os

# In another terminal
DATABASE_URL="postgresql://playaos:<password>@localhost:5433/playaos" pnpm drizzle-kit push

# Option 2: Run from a Lambda or ECS task in the VPC
# (preferred for CI/CD pipelines)
```

### Migration Safety

- Always test migrations against a snapshot/clone first
- Use `drizzle-kit push --dry-run` to preview changes
- Non-destructive migrations (add column, add table) can run anytime
- Destructive migrations (drop column, alter type) require a maintenance window

---

## Monitoring

### Health Check Endpoints

| Service | Endpoint | Expected |
|---------|----------|----------|
| API | `https://api.playaos.app/health` | `200 OK` with `{"status":"ok"}` |
| Platform | `https://app.playaos.app/api/health` | `200 OK` |
| Portal | `https://<slug>.playaos.app/api/health` | `200 OK` |
| Marketing | `https://playaos.app` | `200 OK` (static) |

### CloudWatch Dashboards

After deployment, verify these metrics on the `PlayaOS-Overview` dashboard:

- **ECS:** CPU/memory utilization, running task count, deployment status
- **Aurora:** connections, ACU usage, read/write latency
- **API Gateway:** request count, 4xx/5xx error rate, latency p50/p95/p99
- **Lambda:** invocation count, error count, duration, throttles
- **SQS:** queue depth, DLQ message count
- **S3:** request count, error count

### Alarms

Critical alarms fire to the `playaos-alerts` SNS topic:

| Alarm | Threshold |
|-------|-----------|
| API 5xx rate | > 1% for 5 minutes |
| ECS task unhealthy | Any service < desired count for 5 minutes |
| Aurora connections | > 80% of max for 10 minutes |
| Lambda errors | > 5 errors in 5 minutes |
| SQS DLQ depth | > 0 messages |
| Health check failures | Any endpoint failing for 3 consecutive checks |

### Sentry

- Sentry continues to handle application-level error tracking
- All services report to the `playaos` Sentry project
- Source maps uploaded during Docker build for API/Platform/Portal
- Alert rules configured for new issues and regression detection

### Log Access

```bash
# ECS service logs
aws logs tail /ecs/playaos-api --follow --profile playa-os
aws logs tail /ecs/playaos-platform --follow --profile playa-os
aws logs tail /ecs/playaos-portal --follow --profile playa-os

# Lambda logs
aws logs tail /aws/lambda/playaos-webhook-processor --follow --profile playa-os

# Filter for errors
aws logs filter-log-events \
  --log-group-name /ecs/playaos-api \
  --filter-pattern "ERROR" \
  --start-time $(date -d '1 hour ago' +%s000) \
  --profile playa-os
```
