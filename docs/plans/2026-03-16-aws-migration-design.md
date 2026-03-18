# PlayaOS AWS Migration + Service Decomposition

**Date:** 2026-03-16
**Status:** Approved
**Scope:** Full infrastructure migration from Vercel/SaaS stack to AWS-native, with monolith decomposition into service-oriented monorepo.

## Motivation

- **Control:** Fine-grained scaling, VPC networking, long-running processes
- **Consolidation:** Single cloud provider (AWS) instead of 10+ SaaS vendors
- **Capabilities:** VPC/private networking, custom runtimes, background workers, WebSockets
- **Cost predictability:** Reserved capacity, Fargate Spot, pay-per-use Lambda vs pay-per-seat SaaS

## Architecture Overview

```
                         Route53
                            │
                      ┌─────┴──────┐
                      │ CloudFront  │
                      └─────┬──────┘
              ┌─────────┬───┴───┬──────────┐
              ▼         ▼       ▼          ▼
         app.playaos  {slug}.  api.     playaos.app
           .app      playaos  playaos      / www
              │       .app     .app         │
              ▼         ▼       ▼          ▼
          ┌──────┐ ┌──────┐ ┌─────┐  ┌──────────┐
          │Platfm│ │Portal│ │ API │  │  Astro   │
          │(ECS) │ │(ECS) │ │(ECS)│  │ S3 + CF  │
          └──┬───┘ └──┬───┘ └──┬──┘  └──────────┘
             │        │        │
             ▼        ▼        ▼
          ┌────────────────────────────┐
          │        VPC (private)       │
          │                            │
          │  ┌────────┐  ┌──────────┐  │
          │  │ Aurora  │  │ DynamoDB │  │
          │  │Srvless  │  │ (config) │  │
          │  └────────┘  └──────────┘  │
          │  ┌─────┐  ┌────────────┐   │
          │  │ S3  │  │  Cognito   │   │
          │  └─────┘  └────────────┘   │
          │  ┌─────────────────────┐   │
          │  │   Lambda Workers    │   │
          │  │ (cron, webhooks,    │   │
          │  │  email, push)       │   │
          │  └─────────────────────┘   │
          │  ┌─────────────────────┐   │
          │  │     Lambda AI       │   │
          │  │ (Bedrock/Anthropic) │   │
          │  └─────────────────────┘   │
          └────────────────────────────┘
```

## Monorepo Structure

```
playa-os/
├── apps/
│   ├── platform/       # Next.js — app.playaos.app
│   │                   # Org management, billing, camp setup
│   │                   # Used by camp organizers
│   ├── portal/         # Next.js — {slug}.playaos.app
│   │                   # Camp management, member/admin features
│   │                   # Shelters, interviews, tasks, payments, shifts
│   └── marketing/      # Astro — playaos.app / www
│                       # Public marketing site, per-org branding pages
├── packages/
│   ├── auth/           # Cognito: JWT validation, session utils, middleware
│   │                   # helpers, user pool client, token refresh, org resolution
│   ├── api-client/     # Typed REST/tRPC client for the API service
│   │                   # Used by Platform, Portal, and Workers
│   ├── ui/             # Shared React components, DaisyUI theme, design system
│   │                   # Used by Platform and Portal (not Marketing)
│   ├── db/             # Drizzle schema, migrations, query helpers
│   │                   # Used by API and Workers only — apps never touch DB
│   └── shared/         # TypeScript types, error classes, Zod validators,
│                       # constants, Result<T> type
├── services/
│   ├── api/            # Business logic API (REST or tRPC)
│   │                   # All domain logic: profiles, orgs, shelters, interviews,
│   │                   # payments, tasks, settings
│   ├── workers/        # Lambda handlers
│   │                   # Cron jobs, webhook processing, email (SES), push (SNS)
│   └── ai/            # Anthropic/Bedrock calls
│                       # Kitchen briefing, shopping list, shelter naming, shifts
└── infra/
    └── cdk/            # AWS CDK infrastructure as code (TypeScript)
```

## Apps

### Platform (`app.playaos.app`)

- **Stack:** Next.js on ECS Fargate
- **Purpose:** Organization management console. Camp organizers create orgs, configure settings, manage billing, view cross-org analytics.
- **Auth:** Cognito session, no org context required (user manages multiple orgs).
- **Data access:** Via `api-client` → API service only. Never touches DB directly.

### Portal (`{slug}.playaos.app`)

- **Stack:** Next.js on ECS Fargate
- **Purpose:** Per-camp management app. Members and admins interact with their camp — profiles, shelters, interviews, tasks, shifts, payments, check-in.
- **Auth:** Cognito session + org resolution from subdomain. Profile resolved by `cognitoSub + orgId`.
- **Data access:** Via `api-client` → API service only.

### Marketing (`playaos.app` / `www`)

- **Stack:** Astro, deployed to S3 + CloudFront
- **Purpose:** Public marketing site, pricing, per-org branding pages.
- **Auth:** None (public).
- **Data access:** Static build, or calls API for dynamic per-org content.

## Services

### API Service (`api.playaos.app`)

- **Runtime:** ECS Fargate behind API Gateway
- **Endpoint:** Public (`api.playaos.app`)
- **Responsibilities:**
  - All business logic (profiles, orgs, shelters, interviews, payments, tasks, settings)
  - Cognito JWT validation
  - Multi-tenancy enforcement (orgId scoping)
  - Rate limiting via API Gateway
  - Future: API keys for third-party integrations, mobile app
- **Database access:** Aurora (relational data) + DynamoDB (config/settings)
- **Key rule:** This is the single source of truth for business logic. Apps are thin UI layers.

### Workers Service

- **Runtime:** Lambda + EventBridge
- **Endpoint:** Internal only
- **Responsibilities:**
  - **Cron jobs** (EventBridge Scheduler): stale bookings (3am), application audit (4am), draft cleanup (2am), webhook alerts (every 6h), token expiry (6am)
  - **Webhook processing:** Givebutter payment events (atomic payment updates, member auto-activation)
  - **Email sending:** SES for transactional email, per-camp Resend adapter
  - **Push notifications:** SNS
  - **Background tasks:** Long-running jobs that don't fit in a request cycle

### AI Service

- **Runtime:** Lambda
- **Endpoint:** Internal only (called by API service or Workers)
- **Responsibilities:**
  - Anthropic Claude (via Bedrock or direct API)
  - Kitchen briefing generation, shopping list, shelter naming, shift recommendations
  - Isolated because LLM calls are slow, expensive, and scale independently

## Data Architecture

### Aurora Serverless v2 (Postgres)

Relational domain data. Single cluster, schema-level isolation.

- Profiles, organizations, shelters, interviews, payments, tasks, shifts, applications, documents
- Drizzle ORM (same as today)
- All tenant-scoped tables include `orgId`
- VPC-only access (no public endpoint)
- Scales 0.5 → 128 ACU automatically

### DynamoDB

Operational and config data. Pay-per-request pricing.

| Table | Purpose | Access Pattern |
|-------|---------|---------------|
| `org-settings` | Per-camp config (email provider, API keys, feature flags) | Get by orgId |
| `sessions` | Session/cache data | Get by sessionId, TTL auto-expire |
| `rate-limits` | Rate limiting counters | Increment by key, TTL auto-expire |
| `webhook-delivery` | Webhook delivery tracking/retry | Get by webhookId, query by status |
| `feature-flags` | Feature flag overrides per-camp | Get by orgId + flagName |

## Auth (Cognito)

### Clerk → Cognito Migration

| Clerk Concept | Cognito Equivalent |
|---------------|-------------------|
| Clerk User | Cognito User |
| `clerkUserId` | `cognitoSub` (UUID) |
| Organizations | DB-driven: `orgs` table + `profiles` table (not Cognito groups) |
| `publicMetadata.role` | Pre-token-generation Lambda trigger adds `role` + `orgId` to JWT claims |
| Custom login forms | Custom UI with `amazon-cognito-identity-js` or Amplify Auth |
| SSO (Google, etc.) | Cognito Identity Providers (OIDC/SAML federation) |
| Waitlist | Pre-signup Lambda trigger + `waitlist` DynamoDB table |
| Webhooks | Cognito Lambda triggers (pre-signup, post-confirmation, pre-token-generation, custom-message) |

### Multi-Tenancy Model

- **Cognito handles authentication** (who are you?)
- **Database handles authorization** (what can you do in this org?)
- Org resolution: subdomain → `orgs` table lookup → org context
- Profile resolution: `cognitoSub + orgId` → `profiles` table → role, permissions
- Same pattern as current Clerk integration, different auth provider

### Cognito Lambda Triggers

| Trigger | Purpose |
|---------|---------|
| **Pre-signup** | Validate email domain, check waitlist status, enforce org invite requirements |
| **Post-confirmation** | Create initial profile record, send welcome email via SES |
| **Pre-token-generation** | Add custom claims: `orgId`, `role`, `profileId` (based on request context) |
| **Custom message** | Branded email templates per-org for verification/reset emails |

## AWS Infrastructure (CDK)

| Component | AWS Service | Configuration |
|-----------|-------------|---------------|
| **Compute** | ECS Fargate | Platform, Portal, API as separate services. Fargate Spot for cost savings. |
| **Database** | Aurora Serverless v2 | Postgres 15+, VPC-only, 0.5–128 ACU, auto-scaling |
| **Config DB** | DynamoDB | On-demand capacity, VPC endpoint |
| **Auth** | Cognito | Single user pool, Platform + Portal as app clients |
| **Storage** | S3 | File uploads, Astro static site. VPC endpoint for internal access. |
| **CDN** | CloudFront | All domains. Wildcard cert via ACM for `*.playaos.app`. |
| **API routing** | API Gateway (HTTP API) | Rate limiting, auth, usage plans, future API keys |
| **Email** | SES | Transactional email. Domain verification. Per-camp Resend adapter. |
| **Push** | SNS | Push notifications. Per-camp topic management. |
| **DNS** | Route53 | All domains. Wildcard CNAME for subdomains → CloudFront. |
| **Cron** | EventBridge Scheduler | 5 scheduled rules triggering Lambda workers |
| **Feature flags** | AppConfig | Replaces Firebase Remote Config. Hosted configuration profiles. |
| **Secrets** | Secrets Manager | DB credentials, API keys, third-party tokens |
| **Monitoring** | Sentry + CloudWatch | Sentry for app errors, CloudWatch for infra metrics/logs/alarms |
| **IaC** | CDK (TypeScript) | All infrastructure defined in `infra/cdk/` |

## Per-Camp Configurability

| Integration | Default (platform-managed) | Camp Override |
|-------------|---------------------------|---------------|
| **Email** | SES | Camp provides own Resend API key |
| **Analytics** | None | Camp provides Segment write key |
| **Push** | SNS | Optional enable/disable |
| **CMS** | Custom CMS (future) | — |
| **Feature flags** | AppConfig defaults | Per-camp overrides in DynamoDB |

Config stored in DynamoDB `org-settings` table, read by API service.

## Domain Routing

| Domain | Target | CloudFront Behavior |
|--------|--------|-------------------|
| `playaos.app` / `www.playaos.app` | S3 (Astro) | Static origin |
| `app.playaos.app` | ALB → Platform ECS | Dynamic origin |
| `*.playaos.app` (wildcard) | ALB → Portal ECS | Dynamic origin, subdomain routing |
| `api.playaos.app` | API Gateway → API ECS | API origin |

- Wildcard ACM certificate for `*.playaos.app`
- Route53 wildcard CNAME → CloudFront distribution
- CloudFront behaviors route by host header

## Service Replacement Summary

| Current Service | AWS Replacement | Migration Complexity |
|-----------------|----------------|---------------------|
| Vercel (hosting) | ECS Fargate + ALB + CloudFront | High — Dockerfile, task defs, ALB config |
| Vercel cron | EventBridge + Lambda | Low — same logic, different trigger |
| Vercel AI Gateway | Direct Anthropic API or Bedrock | Low — swap SDK config |
| Neon Postgres | Aurora Serverless v2 | Medium — connection string swap, test queries |
| Cloudflare R2 | S3 | Low — S3-compatible API, swap credentials |
| Clerk | Cognito | High — full auth rewrite (middleware, forms, triggers) |
| Resend | SES (+ per-camp Resend option) | Medium — new email adapter, domain verification |
| OneSignal | SNS | Medium — new push adapter, device token migration |
| Firebase Remote Config | AppConfig | Low — swap SDK |
| Axiom | CloudWatch Logs | Low — swap logging transport |
| Brevo | Drop (waffle-campaigns replaces) | None — remove integration |
| Storyblok | Drop (custom CMS future) | None — already stubbed |
| Segment | Optional per-camp integration | Low — make adapter conditional |

## Services Staying As-Is

| Service | Reason |
|---------|--------|
| **Sentry** | Best-in-class error monitoring, no AWS equivalent at same quality |
| **Givebutter** | Domain-specific payment platform, no replacement needed |

## Key Architectural Rules

1. **Apps never touch the database.** Platform and Portal go through the API service via `api-client`.
2. **Business logic lives in the API service.** Apps are thin UI layers.
3. **Per-camp config lives in DynamoDB.** Fast reads, no Aurora connection pressure.
4. **Relational data lives in Aurora.** Profiles, orgs, payments — anything with joins or transactions.
5. **Background work goes to Lambda.** Cron, webhooks, email, push — isolated from request/response cycle.
6. **AI calls are isolated.** Slow, expensive, scale independently.
7. **All infrastructure is CDK.** No manual AWS console configuration.
