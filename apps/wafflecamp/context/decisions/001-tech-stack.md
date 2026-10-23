# Decision: Tech Stack

## Context
Web application for the Waffles & House camp, serving a web portal, a REST API for the Expo mobile app, and an MCP server; choosing core technologies.

## Decision
- **Framework**: Next.js (App Router, React Server Components, TypeScript) on Vercel
- **Backend/DB**: Supabase — Postgres, Auth, Row-Level Security, Realtime; `createServiceClient()` for admin/server bypass
- **UI**: Tailwind CSS + DaisyUI; `cn()`/clsx for conditional classes
- **State/forms**: Zustand (client state), TanStack Query (server state), React Hook Form + Zod (forms/validation)
- **Tooling**: Biome (lint/format), Vitest (unit), Playwright (E2E)
- **Content**: Sanity CMS (marketing pages)
- **Payments**: Givebutter (hosted checkout + webhooks)
- **Email**: Resend (1:1/batch) + AWS SES pipeline (SQS → Lambda) for bulk
- **Observability**: Sentry + Axiom; Sentry Session Replay is disabled.

## Rationale
Supabase bundles Postgres, Auth, RLS, and Realtime into one managed backend, letting authorization live in the database. Next.js App Router gives RSC + colocated API routes deployed on Vercel. DaisyUI yields fast, consistent UI on Tailwind. Biome is a single fast lint/format tool. The SES pipeline makes bulk email cost-effective at scale while Resend stays for transactional sends.

## Alternatives Considered
- **Firebase** — weaker relational/RLS story than Postgres+Supabase.
- **Clerk / Auth0** — extra vendor; Supabase Auth is integrated and sufficient.
- **Custom Node/Express backend** — more infrastructure to run vs Supabase + Next API routes.
- **shadcn/ui or Tailwind-only** — chose DaisyUI for speed/consistency.
- **Resend-only email** — added SES for cost/scale on bulk sends.

## Outcomes
- 2026-10-12: Disabled Sentry Session Replay at user request: removed the Replay integration and set session/error recording rates to zero. Error reporting, logs, and tracing remain enabled.

## Related
- [Project Intent](../intent/project-intent.md)

## Status
- **Created**: 2026-06-26 (Phase: Intent)
- **Status**: Accepted
