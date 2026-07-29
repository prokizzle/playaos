# Decision: Tech Stack

## Context

A multi-tenant web product serving public marketing pages, an authenticated member portal, an
admin console, a typed public API, and embeddable widgets — built and operated by a small team.

## Decision

- **Framework**: Next.js 16 (App Router), React 19, Server Components by default
- **Language**: TypeScript, strict; no `any`
- **Database**: Supabase Postgres, accessed via Drizzle ORM
- **Auth**: Supabase Auth
- **API service**: Hono on Next.js route handlers
- **Validation**: Zod (+ `drizzle-zod` for schema-derived shapes)
- **Styling**: Tailwind CSS + DaisyUI
- **Client state**: Zustand; **server state**: TanStack Query; **forms**: TanStack Form
- **Email**: Resend (transactional) + Brevo (campaigns)
- **Errors**: Sentry
- **Tests**: Vitest + Testing Library; Playwright for E2E
- **Tooling**: pnpm workspaces, Biome (lint + format)
- **Hosting**: Vercel

## Rationale

Server Components keep data access on the server, which suits a product where nearly every view is
tenant-scoped and authorization-sensitive — less data crosses to the client, so less can leak.

Drizzle keeps schema and query types in TypeScript without a separate generation step, and Zod at
the boundaries means external input is validated once, in one place. Supabase supplies Postgres,
auth, storage, and realtime as one platform, which matters more than any individual component
being best-in-class for a small team.

Biome replaces ESLint and Prettier with one fast tool.

## Alternatives Considered

Rationale for individual choices is captured in the ADRs in `docs/decisions/`. Broad alternatives
are not documented in the existing codebase and are inferred from implementation. Two are visible
in the history: Clerk was used for authentication and fully removed in favour of Supabase Auth
(ADR-018), and Neon + Cloudflare R2 preceded Supabase Postgres + Storage.

## Outcomes

Outcomes are tracked per-decision in the ADR log. Notable: the Clerk → Supabase Auth migration
completed and the legacy columns were dropped (PLA-926); tRPC was frozen in favour of REST
(ADR-054).

## Related

- [Project Intent](../intent/project-intent.md)
- [Decision: Monorepo Architecture](002-monorepo-architecture.md)
- [Decision: Multi-Tenancy Model](003-multi-tenancy-model.md)
- Full decision log: [`docs/decisions/`](../../docs/decisions/)

- [Pattern: Component-Action Injection](../knowledge/patterns/component-action-injection.md)
- [Pattern: Realtime Updates](../knowledge/patterns/realtime-updates.md)
- [Pattern: UI Kit Three-Tier](../knowledge/patterns/ui-kit-three-tier.md)
- [Anti-Pattern: Direct revalidatePath Call](../knowledge/anti-patterns/direct-revalidate-path.md)

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Status**: Accepted
- **Note**: Documented from existing implementation.
