# 031 — Root marketing-only separation

**Status:** Accepted
**Date:** 2026-06-03
**PR:** #574

## Context

The root `src/` app was serving three overlapping concerns: the marketing site (`playaos.app`), the platform console (`app.playaos.app`), and portal routes. This was a legacy from the waffles-admin fork where everything lived in a single Next.js app. The middleware (`src/proxy.ts`) handled subdomain-based routing (251 lines), and the root carried 15+ API route groups, leftover platform route groups from the portal extraction, and an auth layer that no longer served the marketing site.

Meanwhile, four separate Vercel projects already exist for each concern: `playa-os-platform` (`apps/platform`), `playa-os-portal` (`apps/portal`), `playa-os-auth` (`apps/auth`), and `playa-os-api` (`services/api`). The root's platform and portal routing was duplicating work already handled by these dedicated apps.

The root's Supabase auth middleware (`@supabase/ssr`) was injecting cookies and verifying sessions on every request to the marketing site, adding latency and complexity to pages that do not need authentication.

## Decision

Delete all non-marketing code from the root `src/` app. Root becomes a pure static marketing site — no middleware, no subdomain routing, no auth, no API routes beyond CMS/writing features (`api/draft-mode`, `api/unsubscribe`). Platform, portal, auth, and API concerns live exclusively in their respective `apps/` and `services/` Vercel projects.

## Alternatives Considered

### Alternative 1: Keep root as-is, fix the broken parts
- **Pros**: No migration risk, no porting effort
- **Cons**: Perpetuates the confusion of multiple route groups coexisting; middleware continues to add auth overhead to marketing pages; root deps stay bloated with Supabase, Drizzle, and auth packages used only by non-marketing code
- **Why not**: The portal extraction (T66/T67) already moved the core portal routes out. Keeping the root as a hybrid was an interim state that was never intended to be permanent.

### Alternative 2: Move marketing into its own app, keep root as platform
- **Pros**: Root already has the platform routes working (dashboard, orgs, billing, etc.)
- **Cons**: `apps/platform/` already exists with a newer, cleaner implementation. Root's platform routes are the older scaffold — deleting them is less work than porting the marketing site to a new app
- **Why not**: Follows the existing extraction direction. The platform app is the canonical home; root's platform routes are leftovers.

## Consequences

### Positive
- Root Next.js config is simpler: no `experimental.authInterrupts`, no embed CSP/headers
- Root `package.json` drops auth-related deps (`@supabase/ssr`, potentially `@playa-os/db` and `@playa-os/auth`)
- Marketing pages load faster: no middleware executing on every request
- Separation of concerns: each app has exactly one responsibility
- Build times improve: root no longer transpiles portal/platform workspace packages

### Negative
- Webhook handlers and cron jobs need porting to `services/api` (follow-up: PLA-684, PLA-590 follow-up)
- The public apply page moved to portal and needs the SDK `<ApplicationForm>` component (done in PLA-590)
- The `(public)/book`, `(public)/account`, `(public)/confirm`, and `(external)/camp` pages need porting to portal

### Risks
- **Breaking marketing builds**: if remaining marketing code imports deleted lib modules. Mitigation: incremental deletion — delete route groups first, then lib modules, then deps; verify build at each step
- **Losing webhook/cron functionality**: routes were deleted before porting to services/api. Mitigation: PLA-684 (givebutter webhook relocation) is in-progress; other webhooks flagged as follow-ups. Root `vercel.json` cron entries still point to root paths until ported
