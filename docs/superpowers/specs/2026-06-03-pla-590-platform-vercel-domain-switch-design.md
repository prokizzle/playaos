# PLA-590: Platform Vercel domain switch — root becomes pure marketing

**Date:** 2026-06-03
**Linear:** [PLA-590](https://linear.app/feelingmindful/issue/PLA-590)

## Goal

Remove all non-marketing logic from the root `src/` app. Root serves `playaos.app` as a pure static marketing site. Platform, portal, auth, and API routes are served by their respective Vercel projects (`apps/platform`, `apps/portal`, `apps/auth`, `services/api`). No middleware, no auth, no routing — just marketing pages.

## Background

The root `src/` currently carries leftover route groups from the waffles-admin fork and the portal extraction. The middleware (`src/proxy.ts`) routes `app.playaos.app` → platform, `{slug}.playaos.app` → portal, handling Supabase auth cookies. This is wrong — the root should only serve the marketing site (`playaos.app`). Each app already has its own Vercel project and middleware.

## Scope

### 1. Delete root middleware

- **`src/proxy.ts`** — entirely removed. 251 lines of subdomain routing, Supabase auth, cookie handling. Marketing needs none of this.
- **`next.config.mjs`** — remove `transpilePackages` for auth-related workspace packages (Supabase SSR, etc.) if only used by middleware/auth.

### 2. Delete root route groups

| Route group | Pages | Disposition |
|---|---|---|
| `(app)/(auth)/login` | Redirect to auth.playaos.app | **Delete** — portal/platform/auth handle login |
| `(app)/(platform)/**` | dashboard, billing, orgs, settings, team, marketing/pages | **Delete** — lives in apps/platform |
| `(app)/(platform-public)/**` | Layout only | **Delete** |
| `(app)/(portal)/**` | No pages (already extracted) | **Delete** |
| `(app)/(public)/apply` | Application form + actions + hooks | **Port to portal** (§3a) |
| `(app)/(public)/account` | Account management | **Port to portal** or delete |
| `(app)/(public)/book` | Booking page | **Port to portal** (§3b) |
| `(app)/(public)/confirm` | Email confirmation | **Port to portal** or delete |
| `(app)/(public)/privacy`, `/terms`, `/unsubscribed` | Legal pages | **Keep in marketing** |
| `(app)/(embed)/checkout` | Embed checkout page | **Delete** — moved to services/api embed routes |
| `(app)/(external)/camp` | External camp landing | **Port to portal** (§3c) |

### 3. Port missing routes to their homes

#### 3a. Apply page (`(public)/apply`)

**Source:** `src/app/(app)/(public)/apply/`
**Target:** `apps/portal/src/app/apply/`

Files to move:
- `apply/page.tsx` — the multi-step wizard page
- `apply/actions.ts` — `submitApplication` server action + `getDraft`/`saveDraft`
- `apply/application-wizard.tsx` — wizard component
- `apply/hooks/use-apply-auth.ts` — Supabase auth hook for apply flow
- `apply/hooks/use-current-application.ts` — draft state hook
- `apply/layout.tsx`

**Auth change:** Uses `requireOrgContext()` from `@/lib/auth/clerk` (Clerk). Portal uses Supabase auth. The apply page must switch to portal's `requirePortalAuth()` or become a public page (anonymous submission via embed API).

**Decision:** Make the apply page a public page using the embed API path (no member auth required — applicants submit via X-Camp-Key). Remove the `use-apply-auth.ts` Supabase hook and use the embed submission flow instead.

#### 3b. Booking page (`(public)/book`)

**Source:** `src/app/(app)/(public)/book/`
**Target:** `apps/portal/src/app/book/`

Single page — renders camp booking information. No auth required. Straight port.

#### 3c. External camp page (`(external)/camp`)

**Source:** `src/app/(app)/(external)/camp/`
**Target:** `apps/portal/src/app/camp/`

Landing page for camp portals (`{slug}.playaos.app/camp`). The portal middleware already rewrites `/` → `/camp`. Straight port.

### 4. Delete root API routes

Root API routes that have been ported to their respective services:

| API route | Ported to | Disposition |
|---|---|---|
| `api/admin/*` | `apps/portal/src/app/api/admin/` | **Delete root copy** |
| `api/auth/*` | `apps/auth`, `apps/portal` | **Delete root copy** |
| `api/billing/*` | Not yet | **Delete** — not used in prod |
| `api/booking/*` | Not yet | **Port to portal** or delete |
| `api/cron/*` | Not yet | **Port to services/api** |
| `api/embed/*` | `services/api` + we added embed routes | **Delete root copy** |
| `api/health` | All apps | **Delete root copy** |
| `api/member/*` | `apps/portal/src/app/api/member/` | **Delete root copy** |
| `api/orgs/*` | `apps/platform` | **Delete root copy** |
| `api/status` | All apps | **Delete root copy** |
| `api/storage/*` | `apps/portal` | **Delete root copy** |
| `api/v1/*` | `services/api` | **Delete root copy** |
| `api/webhooks/*` | Not yet | **Port to portal or services/api** (§4a) |
| `api/draft-mode` | Marketing (CMS) | **Keep** |
| `api/unsubscribe` | Marketing | **Keep** |

#### 4a. Webhook routes

**Source:** `src/app/api/webhooks/{crowded,givebutter,resend,sanity,stripe,zapier-payment}/`
**Target:** `services/api/src/routes/webhooks/` or `apps/portal/src/app/api/webhooks/`

The givebutter webhook was already refactored by PLA-684 (relocate to portal). The other webhooks follow the same pattern. Port all to `services/api` since they need database access and run as serverless functions.

**Port plan:**
- Givebutter → already in-progress (PLA-684)
- Stripe → port handler + route
- Crowded → port handler + route  
- Resend → port handler + route
- Sanity → port handler + route (CMS webhook)
- Zapier-payment → port handler + route

#### 4b. Cron routes

**Source:** `src/app/api/cron/*`
**Target:** `services/api/src/routes/cron/` (new)

Move cron job handlers to the API service. Update root `vercel.json` cron entries to point to API service endpoints (e.g., `https://api.playaos.app/cron/crowded-reconcile`).

### 5. Clean up root lib

Remove `src/lib/` modules that only served the now-removed routes:
- `src/lib/auth/` — Clerk auth (platform/portal use their own)
- `src/lib/api/` — API helpers for routes being deleted
- `src/lib/webhooks/` — moved to services/api
- `src/lib/payments/` — moved to services/api
- `src/lib/applications/submit.ts` — moved to portal
- `src/lib/email/` — moved to portal
- `src/lib/supabase-server.ts` — no longer needed (middleware deleted)

**Keep** only lib modules used by marketing pages (none expected).

### 6. Clean up root deps

Remove `package.json` dependencies that are only needed by deleted code:
- `@supabase/ssr` — was only used in middleware
- `@playa-os/db` — was used by webhooks, applications, etc (portals/services use their own)
- `@playa-os/auth` — was used by middleware auth
- `jose` — was used by Supabase JWT verification

### 7. Simplify root config

- **`next.config.mjs`** — remove `transpilePackages`, `serverExternalPackages` (if only for auth/middleware)
- **`vercel.json`** — update cron paths if cron jobs moved; otherwise keep docs proxy rewrite
- **`tsconfig.json`** — remove unused path aliases

### 8. Vercel project changes

**`playa-os` (root):**
- Framework: Next.js (unchanged)
- Root Directory: `./` (unchanged)
- Build Command: simplify — no workspace package builds needed if deps removed
- Domain: `playaos.app` (marketing)

**`playa-os-platform` (apps/platform):**
- Already configured correctly
- Confirm domain: `app.playaos.app`

**No new projects needed** — platform, portal, auth, and API already exist.

## Acceptance criteria

- [ ] `src/proxy.ts` deleted; no middleware remains in root
- [ ] Root route groups deleted: `(auth)`, `(platform)`, `(platform-public)`, `(portal)`, `(public)/apply`, `(public)/account`, `(public)/book`, `(public)/confirm`, `(embed)`, `(external)`
- [ ] Apply page ported to `apps/portal/src/app/apply/` using embed API flow
- [ ] Booking page ported to `apps/portal/src/app/book/`
- [ ] Camp page ported to `apps/portal/src/app/camp/`
- [ ] Webhook routes ported to `services/api/src/routes/webhooks/`
- [ ] Cron routes ported to `services/api/src/routes/cron/`
- [ ] Root API routes deleted (admin, auth, billing, booking, cron, embed, health, member, orgs, status, storage, v1, webhooks)
- [ ] Root lib cleaned up (auth, api, webhooks, payments, applications, email, supabase-server)
- [ ] Root deps cleaned up (supabase/ssr, playa-os/db, playa-os/auth, jose)
- [ ] `vercel.json` cron entries updated to point to API service
- [ ] `playaos.app` serves marketing pages only — no auth cookies, no routing
- [ ] `app.playaos.app` serves platform console from `apps/platform`
- [ ] `{slug}.playaos.app` serves camp portal from `apps/portal`
- [ ] All existing tests pass (none broken by removals)
- [ ] Build succeeds for root, portal, platform, and API

## Non-goals

- Not migrating the admin API routes (already in portal)
- Not migrating the member API routes (already in portal)
- Not changing the portal or platform apps themselves
- Not changing the services/api architecture
- Not implementing new features — pure relocation/deletion

## Implementation notes

- **Order matters:** Port routes to target apps FIRST, verify they work, THEN delete from root. Don't delete first or you risk losing code.
- **Apply page auth:** The root apply page uses Clerk `requireOrgContext()`. Portal uses Supabase `requirePortalAuth()`. For PLA-590, make the apply page public (anonymous submission via embed API, same as the external camps flow we built in PLA-481). Remove the `use-apply-auth.ts` Supabase hook.
- **Cron jobs:** Root `vercel.json` has `crons` entries. Update paths from `/api/cron/...` to `https://api.playaos.app/cron/...` after porting the handlers.
- **Webhook routes:** The webhook handlers (`src/lib/webhooks/`) are imported by the route files (`src/app/api/webhooks/`). Both must move together to `services/api`.
- **Testing:** Each port must include the existing tests from root. Don't leave tests behind.
- **Rollback safety:** All deletions happen in one PR. If anything breaks, the root Next.js app can be redeployed from the previous commit.
