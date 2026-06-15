# GitHub Copilot Instructions — PlayaOS

PlayaOS is a multi-tenant Burning Man camp portal. This is a pnpm monorepo with three package groups:

| Directory | Purpose |
|-----------|---------|
| `apps/` | Deployable Next.js apps — `portal` (camp portal), `platform` (org management console), `auth` (Supabase Auth sign-in) |
| `packages/` | Shared libraries — `db`, `shared`, `auth`, `casl`, `portal-data`, `portal-ui`, `portal-infra`, `portal-auth`, `api-client`, `sdk`, `ui`, `ui-default`, `ui-kit` |
| `services/api/` | Hono API service (Next.js App Router shell on Vercel) |

The root `src/` hosts the marketing/public site and `(platform)` console routes. The camp portal lives entirely in `apps/portal/`.

## Namespace gotcha

Two package namespaces that are easy to mix up:

- `@playaos/*` (no hyphen) — UI kit packages: `@playaos/ui`, `@playaos/ui-default`, `@playaos/ui-kit`, `@playaos/sdk`, `@playaos/api-client`
- `@playa-os/*` (hyphen) — backend/data packages: `@playa-os/db`, `@playa-os/shared`, `@playa-os/auth`, `@playa-os/casl`, `@playa-os/portal-*`

Wrong namespace → broken import that TypeScript may not catch at build time.

## Auth patterns

- **Portal server actions:** `requireOrgContext()` from `@playa-os/portal-auth/context` — returns `{ orgId, profileId, ... }`. This is the portal package; do not use `@/lib/auth/clerk` in portal code.
- **Admin-only actions:** `requireAdminContext()` from `@playa-os/portal-auth/context` — throws `ForbiddenError` for non-admins.
- **API routes (`services/api`):** `getAuthenticatedUser(request)` from `@playa-os/portal-infra/api/auth`.
- Wrap server actions with `withErrorHandling()`, return `Result<T>`.

## Multi-tenancy (critical)

Every tenant-scoped table has `orgId`. **Always** filter queries with `eq(table.orgId, orgId)`.

Common pitfalls:
- Scope JOIN conditions to `orgId` too, not just the WHERE clause.
- Internal helpers (notifications, lookups) must also scope to `orgId`.
- Never derive `year` from `new Date().getFullYear()` — use data fields.

## Cache invalidation

Never call `revalidatePath()` directly. Use the `invalidate` helper for the app you're in:
- **Portal:** `import { invalidate } from "@playa-os/portal-infra/cache/invalidate"`
- **Platform:** `import { invalidate } from "@/lib/cache/invalidate"` (lives in `apps/platform/src/lib/cache/invalidate.ts`)

## Database

- **Drizzle ORM** against Supabase Postgres. All field names are camelCase.
- `db` (alias `dbAdmin`) bypasses RLS — use for system jobs, webhooks, migrations.
- `dbRls` enforces row-level security — use for user-scoped reads/writes with `.rls(buildRlsToken(...), async (tx) => ...)`.
- Sub-path imports: `@playa-os/db/schema`, `@playa-os/db/client`, `@playa-os/db/queries`, `@playa-os/db/schemas`, `@playa-os/db/plans`.

## Code style

- **Linter:** Biome (not ESLint). 2 spaces, 120 cols, double quotes, semicolons, trailing commas.
- **TypeScript:** No `any`; prefer `interface` for objects; avoid non-null assertion `!`; use proper null checks.
- **React:** Default to Server Components; `"use client"` only when needed. No inline styles — use Tailwind + `cn()`.
- **State:** `useState` for component-local state; Zustand for cross-component or shared state. URL search params for filter state.
- **Imports:** `@/*` maps to `./src/*` in each app. Workspace packages use tsconfig `paths` aliases.

## Error handling

- Server actions: `withErrorHandling()` wrapper, `Result<T>` return, `requireOrgContext()` call.
- Throw typed errors: `AuthError`, `NotFoundError`, `ConflictError`, `ValidationError`.
- API routes: validate JSON bodies with Zod `schema.safeParse` — no manual `if (!field)` guards.
- Client: `logError()` from `@playa-os/portal-infra/errors/logger` (portal) or the equivalent in-app logger — not Sentry directly.
- Fire-and-forget async calls need `.catch(pushNoop)` to prevent unhandled rejections.

## UI kit

Three-tier: `@playaos/ui` (headless) → `@playaos/ui-default` (DaisyUI base) → `@playaos/ui-kit` (PlayaOS branded). Portal and platform import from `@playaos/ui-kit`. Don't pass `<h1>` inside `PageHeader` (it wraps `title` in one). `Field` requires `htmlFor`.

## Middleware

`src/proxy.ts` is the Next.js middleware file (not `middleware.ts`; currently on disk as `src/proxy.disabled.ts` pending rename). It sets the `x-org-host` header from the subdomain for org resolution. To forward headers to Server Components, use `NextResponse.next({ request: { headers: requestHeaders } })`.

## Testing

- Vitest + Testing Library. Tests colocated next to source (`Component.test.tsx`).
- Mock both `requireOrgContext` and `requireAdminContext` in admin action tests.
- Playwright test files must end in `.public.spec.ts`, `.owner.spec.ts`, `.admin.spec.ts`, or `.member.spec.ts` — other suffixes are silently ignored.
