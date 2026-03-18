# PlayaOS AWS Migration — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Migrate PlayaOS from Vercel/SaaS to AWS-native infrastructure with service decomposition into monorepo.

**Architecture:** Monorepo with 3 apps (Platform, Portal, Marketing), 3 services (API, Workers, AI), shared packages (auth, db, ui, api-client, shared), all deployed on AWS (ECS Fargate, Aurora, S3, Lambda, Cognito, DynamoDB).

**Tech Stack:** Next.js, Astro, TypeScript, AWS CDK, ECS Fargate, Aurora Serverless v2, DynamoDB, Cognito, S3, SES, SNS, Lambda, EventBridge, API Gateway, CloudFront, Route53

**Design Doc:** `docs/plans/2026-03-16-aws-migration-design.md`

---

## Phase Overview

| Phase | Name | Depends On | Estimated Tasks |
|-------|------|-----------|-----------------|
| 0 | Monorepo Setup | — | 8 |
| 1 | AWS Foundation (CDK) | — | 12 |
| 2 | API Service | Phase 0 | 15 |
| 3 | Auth Migration (Cognito) | Phase 1, 2 | 12 |
| 4 | Service Migrations (SES, SNS, S3, etc.) | Phase 1 | 10 |
| 5 | App Split (Platform + Portal + Marketing) | Phase 2, 3 | 10 |
| 6 | Workers + AI Services | Phase 0, 1 | 8 |
| 7 | Deploy + DNS Cutover | Phase 1-6 | 8 |

Phases 0 and 1 can run in parallel. Phase 4 can overlap with Phases 2-3.

---

## Phase 0: Monorepo Setup

**Goal:** Restructure the codebase into a pnpm workspace monorepo with shared packages, without changing any functionality.

### Task 0.1: Initialize pnpm workspace

**Files:**
- Create: `pnpm-workspace.yaml`
- Modify: `package.json` (root workspace config)
- Modify: `tsconfig.json` (path aliases)

**Step 1: Create workspace config**

```yaml
# pnpm-workspace.yaml
packages:
  - "apps/*"
  - "packages/*"
  - "services/*"
  - "infra/*"
```

**Step 2: Update root package.json**

Add workspace scripts, ensure `"private": true`.

**Step 3: Verify existing app still builds**

Run: `pnpm run build`
Expected: PASS (no functional changes)

**Step 4: Commit**

```bash
git add pnpm-workspace.yaml package.json
git commit -m "chore: initialize pnpm workspace monorepo"
```

### Task 0.2: Extract `packages/shared`

**Files:**
- Create: `packages/shared/package.json`
- Create: `packages/shared/tsconfig.json`
- Move: `src/lib/errors/` → `packages/shared/src/errors/`
- Move: shared types, constants, validators

**Step 1: Create package scaffold**
**Step 2: Move error classes (ActionError, AuthError, NotFoundError, etc.)**
**Step 3: Move Result<T> type and helpers**
**Step 4: Move Zod validators used across domains**
**Step 5: Update imports in consuming code**
**Step 6: Run tests to verify nothing broke**

Run: `pnpm test`
Expected: PASS

**Step 7: Commit**

### Task 0.3: Extract `packages/db`

**Files:**
- Create: `packages/db/package.json`
- Move: `src/lib/drizzle/` → `packages/db/src/`
- Move: `drizzle.config.ts` → `packages/db/`
- Move: `migrations/` → `packages/db/migrations/`
- Move: `src/lib/queries/` → `packages/db/src/queries/`

**Step 1: Create package scaffold**
**Step 2: Move Drizzle schema, config, and migrations**
**Step 3: Move query helpers**
**Step 4: Update imports throughout codebase**
**Step 5: Verify migrations still work**

Run: `pnpm --filter db db:pull`
Expected: PASS

**Step 6: Commit**

### Task 0.4: Extract `packages/ui`

**Files:**
- Create: `packages/ui/package.json`
- Move: shared components from `src/components/` that are used across platform and portal

**Step 1: Identify shared components (buttons, forms, modals, layout primitives)**
**Step 2: Create package scaffold with Tailwind/DaisyUI config**
**Step 3: Move shared components**
**Step 4: Update imports**
**Step 5: Verify build**
**Step 6: Commit**

### Task 0.5: Extract `packages/auth` (stub)

**Files:**
- Create: `packages/auth/package.json`
- Create: `packages/auth/src/index.ts` (re-exports current Clerk auth for now)

Create a thin wrapper that re-exports the current Clerk auth utilities. This will be replaced with Cognito in Phase 3, but having the package boundary now makes the swap clean.

**Step 1: Create package with Clerk re-exports**
**Step 2: Update app imports to use `@playa-os/auth`**
**Step 3: Verify build and tests**
**Step 4: Commit**

### Task 0.6: Extract `packages/api-client` (stub)

**Files:**
- Create: `packages/api-client/package.json`
- Create: `packages/api-client/src/index.ts`

Stub package. Will contain the typed client for calling the API service once it exists (Phase 2).

**Step 1: Create package scaffold with typed client interface**
**Step 2: Commit**

### Task 0.7: Move existing app to `apps/portal`

**Files:**
- Move: `src/` → `apps/portal/src/`
- Move: `next.config.ts` → `apps/portal/`
- Move: `tailwind.config.ts` → `apps/portal/`
- Update: all package.json references

The current monolith becomes the Portal app. Platform will be extracted from it in Phase 5.

**Step 1: Move app files**
**Step 2: Update path aliases and configs**
**Step 3: Verify build**

Run: `pnpm --filter portal build`
Expected: PASS

**Step 4: Verify tests**

Run: `pnpm --filter portal test`
Expected: PASS

**Step 5: Commit**

### Task 0.8: Verify full workspace

**Step 1: Run full build from root**

Run: `pnpm -r build`
Expected: All packages and apps build

**Step 2: Run full test suite**

Run: `pnpm -r test`
Expected: All tests pass

**Step 3: Commit and tag**

```bash
git tag monorepo-migration-complete
```

---

## Phase 1: AWS Foundation (CDK)

**Goal:** Provision all AWS infrastructure using CDK. No code migration yet — just the empty infrastructure ready to receive services.

### Task 1.1: CDK project setup

**Files:**
- Create: `infra/cdk/package.json`
- Create: `infra/cdk/bin/playa-os.ts`
- Create: `infra/cdk/lib/stacks/`

**Step 1: Initialize CDK project**

```bash
cd infra && npx cdk init app --language typescript
```

**Step 2: Define stack structure**

```
infra/cdk/lib/stacks/
├── networking-stack.ts    # VPC, subnets, security groups
├── database-stack.ts      # Aurora Serverless v2, DynamoDB tables
├── auth-stack.ts          # Cognito user pool, app clients, triggers
├── storage-stack.ts       # S3 buckets, CloudFront distributions
├── compute-stack.ts       # ECS cluster, Fargate services, ALB
├── api-stack.ts           # API Gateway
├── messaging-stack.ts     # SES, SNS
├── scheduling-stack.ts    # EventBridge rules, Lambda workers
└── dns-stack.ts           # Route53, ACM certificates
```

**Step 3: Commit**

### Task 1.2: Networking Stack

- VPC with public/private subnets across 2 AZs
- NAT Gateway (single for cost, can add HA later)
- Security groups for ECS, Aurora, Lambda
- VPC endpoints for S3, DynamoDB, Secrets Manager

### Task 1.3: Database Stack

- Aurora Serverless v2 cluster (Postgres 15, 0.5-128 ACU)
- DynamoDB tables: `org-settings`, `sessions`, `rate-limits`, `webhook-delivery`, `feature-flags`
- Secrets Manager for DB credentials
- VPC-only access for Aurora

### Task 1.4: Auth Stack

- Cognito User Pool with email sign-in
- App clients: Platform, Portal
- Lambda triggers: pre-signup, post-confirmation, pre-token-generation, custom-message
- Google/SSO Identity Provider configuration

### Task 1.5: Storage Stack

- S3 bucket for file uploads (private, presigned URLs)
- S3 bucket for Astro marketing site (public, website hosting)
- CloudFront distributions

### Task 1.6: Compute Stack

- ECS Cluster
- Fargate service definitions (Platform, Portal, API)
- ALB with host-based routing
- ECR repositories for Docker images
- Auto-scaling policies

### Task 1.7: API Stack

- API Gateway (HTTP API)
- Integration with ECS API service
- Rate limiting, CORS, usage plans
- Custom domain: `api.playaos.app`

### Task 1.8: Messaging Stack

- SES domain verification for `playaos.app`
- SES configuration set for tracking
- SNS platform applications (iOS, Android push)
- SNS topics for notifications

### Task 1.9: Scheduling Stack

- EventBridge Scheduler rules for 5 cron jobs
- Lambda function scaffolds for workers
- IAM roles for Lambda execution

### Task 1.10: DNS Stack

- Route53 hosted zone for `playaos.app`
- ACM wildcard certificate for `*.playaos.app`
- DNS records: `app.`, `api.`, `www.`, wildcard `*.`

### Task 1.11: AppConfig Setup

- AppConfig application
- Configuration profiles for feature flags
- Deployment strategy (linear 10% per minute)

### Task 1.12: Deploy and verify

**Step 1: Deploy all stacks to dev account**

```bash
cd infra/cdk && npx cdk deploy --all
```

**Step 2: Verify resources created**
**Step 3: Run connectivity tests (can Lambda reach Aurora? Can ECS reach S3?)**
**Step 4: Commit**

---

## Phase 2: API Service

**Goal:** Extract all business logic from Next.js server actions into a standalone API service. This is the largest phase.

### Task 2.1: API service scaffold

**Files:**
- Create: `services/api/package.json`
- Create: `services/api/src/index.ts`
- Create: `services/api/src/router.ts`
- Create: `services/api/Dockerfile`

**Step 1: Set up Express/Fastify or tRPC server**
**Step 2: Configure Drizzle connection to Aurora**
**Step 3: Add health check endpoint**
**Step 4: Write Dockerfile**
**Step 5: Verify local run**

Run: `pnpm --filter api dev`
Expected: Server starts on port 4000, health check returns 200

**Step 6: Commit**

### Task 2.2: Auth middleware for API

**Step 1: Write Cognito JWT validation middleware**
**Step 2: Write org resolution middleware (from header or JWT claim)**
**Step 3: Write tests for auth middleware**
**Step 4: Commit**

### Task 2.3-2.12: Extract domain modules

Each server action file becomes an API route module. Extract in domain order:

| Task | Domain | Current Location | API Route |
|------|--------|-----------------|-----------|
| 2.3 | Profiles | `src/app/(portal)/admin/members/actions.ts` | `POST /profiles/*` |
| 2.4 | Organizations | `src/app/(platform)/orgs/*/actions.ts` | `POST /orgs/*` |
| 2.5 | Shelters | `src/app/(portal)/admin/shelters/actions.ts` | `POST /shelters/*` |
| 2.6 | Interviews | `src/app/(portal)/admin/interviews/actions.ts` | `POST /interviews/*` |
| 2.7 | Tasks | `src/app/(portal)/admin/tasks/actions.ts` | `POST /tasks/*` |
| 2.8 | Shifts | `src/app/(portal)/admin/shifts/actions.ts` | `POST /shifts/*` |
| 2.9 | Payments | `src/app/(portal)/admin/payments/actions.ts` | `POST /payments/*` |
| 2.10 | Settings | `src/app/(portal)/admin/settings/actions.ts` | `POST /settings/*` |
| 2.11 | Applications | `src/app/(portal)/admin/applications/actions.ts` | `POST /applications/*` |
| 2.12 | Documents | `src/app/(portal)/admin/documents/actions.ts` | `POST /documents/*` |

For each task:
1. Write failing test for the API endpoint
2. Extract business logic from server action into API handler
3. Server action becomes a thin wrapper calling `api-client`
4. Run tests, verify pass
5. Commit

### Task 2.13: Build typed `api-client`

**Step 1: Generate typed client from API routes (tRPC auto-generates, REST needs OpenAPI/codegen)**
**Step 2: Update `packages/api-client` with real implementation**
**Step 3: Verify apps can call API through client**
**Step 4: Commit**

### Task 2.14: DynamoDB integration for config

**Step 1: Add DynamoDB client to API service**
**Step 2: Implement org-settings read/write**
**Step 3: Implement feature flag lookups**
**Step 4: Write tests**
**Step 5: Commit**

### Task 2.15: API Gateway integration tests

**Step 1: Deploy API to ECS (dev)**
**Step 2: Configure API Gateway to route to ECS**
**Step 3: Test end-to-end through API Gateway**
**Step 4: Commit**

---

## Phase 3: Auth Migration (Clerk → Cognito)

**Goal:** Replace Clerk with Cognito for all authentication.

### Task 3.1: Cognito Lambda triggers

- Pre-signup: email validation, waitlist check, org invite enforcement
- Post-confirmation: create profile, send welcome email
- Pre-token-generation: inject orgId, role, profileId claims
- Custom-message: per-org branded email templates

### Task 3.2: Rewrite `packages/auth`

- Replace Clerk SDK with `amazon-cognito-identity-js`
- JWT validation using Cognito JWKS
- Session management (access token + refresh token)
- `requireAuth()`, `requireOrgContext()` equivalents

### Task 3.3: Rewrite middleware

- Replace Clerk auth in `src/proxy.ts` with Cognito token validation
- Org resolution from subdomain (same pattern, different JWT source)
- Header forwarding for server components

### Task 3.4: Rewrite login forms

- Email/password sign-in with Cognito
- Email/password sign-up with Cognito
- SSO (Google) via Cognito Identity Providers
- Waitlist form (DynamoDB-backed)
- Password reset flow
- Email verification flow

### Task 3.5: Profile linkage migration

- Migrate `clerkUserId` → `cognitoSub` in profiles table
- Update all queries referencing `clerkUserId`
- Add migration script for existing data (none currently, no customers)

### Task 3.6-3.10: Test each auth flow

| Task | Flow |
|------|------|
| 3.6 | Email/password signup → verify → login |
| 3.7 | SSO (Google) signup/login |
| 3.8 | Waitlist → approval → signup |
| 3.9 | Password reset |
| 3.10 | Multi-org: user with profiles in multiple camps |

### Task 3.11: Remove Clerk

- Remove `@clerk/nextjs` dependency
- Remove Clerk env vars
- Remove Clerk webhook handlers
- Update CLAUDE.md

### Task 3.12: Commit and verify full auth flow

---

## Phase 4: Service Migrations

**Goal:** Replace SaaS integrations with AWS equivalents.

### Task 4.1: Email — Resend → SES

- Rewrite `src/lib/email/client.ts` as adapter pattern
- Default: SES implementation
- Optional: per-camp Resend (read API key from DynamoDB org-settings)
- Verify domain in SES, set up DKIM/SPF
- Migrate email templates to work with both providers

### Task 4.2: Push — OneSignal → SNS

- Rewrite `src/lib/notifications/` to use SNS
- Platform application for iOS/Android
- Per-camp topic management
- Device token registration endpoint

### Task 4.3: Storage — R2 → S3

- Update `src/lib/storage/client.ts` to use S3 SDK
- Swap presigned URL generation (same API shape, different SDK)
- Update CORS config on S3 bucket
- VPC endpoint for internal access

### Task 4.4: Feature Flags — Firebase RC → AppConfig

- New feature flag client using AppConfig
- Per-camp overrides via DynamoDB
- Hot-reload without deploy

### Task 4.5: AI — Vercel AI Gateway → Bedrock or Direct Anthropic

- Update `src/lib/ai/index.ts` to use Bedrock SDK or direct Anthropic
- Lambda deployment for AI service
- Keep same interfaces, swap provider

### Task 4.6: Logging — Axiom → CloudWatch

- Replace Axiom transport with CloudWatch Logs
- Structured JSON logging
- Log groups per service

### Task 4.7: Remove deprecated integrations

- Remove Brevo (waffle-campaigns replaces)
- Remove Storyblok stubs (custom CMS future)
- Remove Firebase SDK
- Clean up env vars

---

## Phase 5: App Split

**Goal:** Split the monolith into separate Platform and Portal apps, plus Astro marketing site.

### Task 5.1: Create `apps/platform`

- New Next.js app
- Move `(platform)` route group into `apps/platform/src/app/`
- Configure for `app.playaos.app`
- Uses `@playa-os/api-client`, `@playa-os/auth`, `@playa-os/ui`

### Task 5.2: Extract Portal routes

- `apps/portal/` keeps `(portal)` route group
- Remove `(platform)` routes from portal
- Configure for `{slug}.playaos.app`

### Task 5.3: Create `apps/marketing`

- New Astro project
- Move/recreate marketing pages
- Configure for `playaos.app` / `www`
- Static build → S3 + CloudFront

### Task 5.4: Shared auth routes

- Login/signup forms shared via `@playa-os/ui` or duplicated per-app
- Both apps use same Cognito user pool, different app clients

### Task 5.5: Dockerfiles for each app

- `apps/platform/Dockerfile`
- `apps/portal/Dockerfile`
- `services/api/Dockerfile`
- Multi-stage builds, shared base image

### Task 5.6-5.8: Verify each app independently

| Task | App | Verification |
|------|-----|-------------|
| 5.6 | Platform | Build, run locally, auth flow, org management |
| 5.7 | Portal | Build, run locally, auth flow, camp management |
| 5.8 | Marketing | Build, deploy to S3, verify public pages |

### Task 5.9: Integration test all apps together

- Docker Compose for local development
- All apps + API + Aurora (local Postgres) + LocalStack (S3, DynamoDB)

### Task 5.10: Commit

---

## Phase 6: Workers + AI Services

**Goal:** Extract background processing into Lambda functions.

### Task 6.1: Worker Lambda scaffold

- `services/workers/package.json`
- Handler structure: one handler per job type
- Shared utilities for DB, SES, SNS access

### Task 6.2: Migrate cron jobs

| Cron | Schedule | Handler |
|------|----------|---------|
| Stale bookings | 3am UTC | `handlers/stale-bookings.ts` |
| Application audit | 4am UTC | `handlers/application-audit.ts` |
| Draft cleanup | 2am UTC | `handlers/draft-cleanup.ts` |
| Webhook alerts | Every 6h | `handlers/webhook-alerts.ts` |
| Token expiry | 6am UTC | `handlers/token-expiry.ts` |

### Task 6.3: Migrate webhook handlers

- Givebutter webhook processing → Lambda
- API Gateway webhook endpoint → Lambda trigger
- Atomic payment updates, member auto-activation

### Task 6.4: Email worker

- SES sending Lambda (handles queue from API service)
- Per-camp Resend adapter
- Retry logic, dead letter queue

### Task 6.5: Push notification worker

- SNS sending Lambda
- Device targeting by userId, role, segment

### Task 6.6: AI service Lambda

- `services/ai/package.json`
- Anthropic/Bedrock integration
- Handlers: kitchen-briefing, shopping-list, shelter-naming, shift-recommendations
- Invoked by API service via Lambda invoke or SQS

### Task 6.7: Test all workers locally

- SAM local invoke or Docker
- Verify each handler with test events

### Task 6.8: Commit

---

## Phase 7: Deploy + DNS Cutover

**Goal:** Deploy everything to AWS and cut over DNS.

### Task 7.1: CI/CD pipeline

- GitHub Actions workflows per service
- Build → Test → Push to ECR → Deploy to ECS
- Astro build → S3 sync → CloudFront invalidation
- Lambda zip → deploy
- CDK diff → deploy (manual approval for prod)

### Task 7.2: Deploy all services to staging

- Deploy ECS services (Platform, Portal, API)
- Deploy Lambda workers + AI
- Deploy Astro to S3
- Configure API Gateway

### Task 7.3: Staging smoke tests

- Auth flows (signup, login, SSO, password reset)
- CRUD operations through API
- Cron job execution
- Email sending (SES sandbox)
- Push notification (test device)
- File upload/download (S3)

### Task 7.4: Production deploy

- Deploy all CDK stacks to production
- Deploy services to production ECS
- Deploy Lambdas to production

### Task 7.5: DNS cutover

- Route53: point `*.playaos.app` to CloudFront
- Verify wildcard routing
- Verify SSL (ACM wildcard cert)

### Task 7.6: Monitoring setup

- Sentry DSN for each service
- CloudWatch alarms for ECS, Aurora, Lambda
- CloudWatch dashboards
- Error rate alerts

### Task 7.7: Remove Vercel

- Remove `vercel.json`
- Remove Vercel env vars
- Remove Vercel project
- Update CLAUDE.md

### Task 7.8: Final verification

- Full regression test on production
- DNS propagation check
- Performance baseline
- Cost monitoring setup (AWS Cost Explorer alerts)

---

## Backlog Impact

The AWS migration changes the context for existing Linear issues. See the "Backlog Rethink" section in the design doc for how to handle existing parity, bug, and feature issues in the new architecture.
