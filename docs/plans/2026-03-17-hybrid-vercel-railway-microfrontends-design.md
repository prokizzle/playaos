# Hybrid Vercel + Railway Architecture with Microfrontends

**Date:** 2026-03-17
**Status:** Approved
**Scope:** Split deployment between Vercel (all frontends as microfrontends) and Railway (backend services).

## Motivation

- **Vercel for frontends** — optimized for Next.js (edge functions, ISR, preview deploys, image optimization, Turborepo remote caching)
- **Railway for backend** — always-on API service, managed Postgres, cron workers
- **Microfrontends** — one micro-app per top-level pathname for independent deploys, isolated failures, small codebases
- **Cost** — ~$50-60/mo vs $130-150/mo for pure AWS

## Deployment Distribution

| Platform | Services | Cost |
|----------|----------|------|
| **Vercel** (3 projects) | Platform container + 3 zones, Portal container + 22 zones, Marketing (Astro) | ~$20/mo (Pro) |
| **Railway** | API, Workers, Postgres, Redis | ~$30-40/mo (Pro) |
| **Clerk** | Auth (all frontends + API) | Free (10K MAU) |
| **Total** | | **~$50-60/mo** |

## Architecture Overview

```
                    Vercel (Frontends)
    ┌──────────────────┬──────────────────┬─────────────┐
    │                  │                  │             │
  Platform           Portal           Marketing
  Container          Container         (Astro)
    │                  │
  3 zones          22+ zones
  /orgs             /admin/members
  /settings         /admin/shifts
  /billing          /member/profile
                    ...
    │                  │
    └────────┬─────────┘
             │
         API calls
             │
             ▼
         Railway (Backend)
    ┌────────┬────────┬────────┐
    │        │        │        │
   API    Workers  Postgres  Redis
  (Hono)  (cron)
```

## Monorepo Structure

```
playa-os/
├── apps/
│   │── platform/                    # Vercel — container shell
│   ├── platform-orgs/               # Vercel zone — /orgs/*
│   ├── platform-settings/           # Vercel zone — /settings
│   ├── platform-billing/            # Vercel zone — /billing (future)
│   │
│   ├── portal/                      # Vercel — container shell
│   ├── portal-admin-members/        # Vercel zone — /admin/members
│   ├── portal-admin-applications/   # Vercel zone — /admin/applications
│   ├── portal-admin-shelters/       # Vercel zone — /admin/shelters
│   ├── portal-admin-shifts/         # Vercel zone — /admin/shifts
│   ├── portal-admin-payments/       # Vercel zone — /admin/payments
│   ├── portal-admin-kitchen/        # Vercel zone — /admin/kitchen
│   ├── portal-admin-settings/       # Vercel zone — /admin/settings
│   ├── portal-admin-email/          # Vercel zone — /admin/email
│   ├── portal-admin-documents/      # Vercel zone — /admin/documents
│   ├── portal-admin-calendar/       # Vercel zone — /admin/calendar
│   ├── portal-admin-checkin/        # Vercel zone — /admin/checkin
│   ├── portal-admin-vendors/        # Vercel zone — /admin/vendors
│   ├── portal-member-profile/       # Vercel zone — /member/profile
│   ├── portal-member-onboarding/    # Vercel zone — /member/onboarding
│   ├── portal-member-shelter/       # Vercel zone — /member/shelter
│   ├── portal-member-pay-dues/      # Vercel zone — /member/pay-dues
│   ├── portal-member-checklist/     # Vercel zone — /member/checklist
│   ├── portal-member-documents/     # Vercel zone — /member/documents
│   ├── portal-member-packing/       # Vercel zone — /member/packing
│   ├── portal-member-bikes/         # Vercel zone — /member/bikes
│   ├── portal-login/                # Vercel zone — /login
│   ├── portal-apply/                # Vercel zone — /apply
│   │
│   └── marketing/                   # Vercel — Astro static site
│
├── packages/
│   ├── ui/            # Shared layout, nav, sidebar, toasts, modals, theme
│   ├── auth/          # Clerk wrapper (Cognito fallback preserved), middleware
│   ├── api-client/    # tRPC + REST clients
│   ├── db/            # Drizzle schema (API/workers only)
│   └── shared/        # Types, errors, validators, storage, feature flags
│
├── services/
│   ├── api/           # Railway — Hono + tRPC (265 procedures)
│   ├── workers/       # Railway — cron runner (5 jobs)
│   └── ai/            # Railway or Lambda (future)
│
└── turbo.json         # Turborepo config with remote caching
```

## Container App Responsibilities

Containers (`apps/platform/` and `apps/portal/`) own shared concerns:

| Concern | Implementation | Source |
|---------|---------------|--------|
| HTML shell | Root `<html>`, `<body>`, fonts, theme | Container |
| Auth context | Clerk session provider (`@clerk/nextjs`), shared via subdomain cookies | `@playa-os/auth` wrapping Clerk |
| Top nav | Logo, user menu, org switcher / camp branding | `@playa-os/ui` |
| Sidebar nav | Zone-aware: zones register nav items via config | `@playa-os/ui` |
| Toasts/notifications | Global toast provider, notification bell | `@playa-os/ui` |
| Breadcrumbs | Auto-generated from route, zone-aware | `@playa-os/ui` |
| Error boundary | Global error + 404 fallback | Container |
| Zone routing | `next.config.ts` rewrites to delegate to zones | Container |

## Zone App Anatomy

Each zone is a minimal Next.js app:

```
portal-admin-shifts/
├── package.json         # @playa-os/portal-admin-shifts
│                        # deps: @playa-os/ui, @playa-os/api-client, @playa-os/auth
├── next.config.ts       # basePath: "/admin/shifts"
├── src/app/
│   ├── layout.tsx       # imports ShellLayout from @playa-os/ui (zero duplication)
│   ├── page.tsx         # shift list
│   ├── [shiftId]/
│   │   └── page.tsx     # shift detail
│   └── create/
│       └── page.tsx     # create shift
└── tsconfig.json
```

**Key rules:**
- Each zone sets `basePath` in `next.config.ts` matching its pathname
- Zones import `ShellLayout` from `@playa-os/ui` — NO duplicated layout code
- Zones use `@playa-os/api-client` for data — NO direct DB access
- Zones use `@playa-os/auth` for session — NO custom auth logic

## Vercel Microfrontends Wiring

Container `next.config.ts` routes to zones:

```typescript
// apps/portal/next.config.ts
const nextConfig = {
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/admin/members/:path*", destination: `${process.env.ZONE_ADMIN_MEMBERS_URL}/admin/members/:path*` },
        { source: "/admin/shifts/:path*", destination: `${process.env.ZONE_ADMIN_SHIFTS_URL}/admin/shifts/:path*` },
        { source: "/member/profile/:path*", destination: `${process.env.ZONE_MEMBER_PROFILE_URL}/member/profile/:path*` },
        // ... one per zone
      ],
    };
  },
};
```

Vercel resolves these internally in production (no network hop). In dev, each zone runs on its own port.

## Shared Package: `@playa-os/ui`

The UI package prevents duplication across zones:

```
packages/ui/
├── src/
│   ├── layouts/
│   │   ├── ShellLayout.tsx      # Full app shell (nav + sidebar + content area)
│   │   ├── AdminLayout.tsx      # Admin-specific layout (wraps ShellLayout)
│   │   └── MemberLayout.tsx     # Member-specific layout
│   ├── nav/
│   │   ├── TopNav.tsx           # Top navigation bar
│   │   ├── Sidebar.tsx          # Sidebar with zone-aware nav items
│   │   └── Breadcrumbs.tsx      # Auto-generated breadcrumbs
│   ├── feedback/
│   │   ├── ToastProvider.tsx    # Global toast system
│   │   └── NotificationBell.tsx # Notification dropdown
│   ├── components/
│   │   ├── Button.tsx, Modal.tsx, Table.tsx, Form.tsx, ...
│   │   └── (all shared DaisyUI components)
│   └── index.ts
```

## Turborepo Config

```jsonc
{
  "$schema": "https://turbo.build/schema.json",
  "globalDependencies": ["**/.env.*local"],
  "tasks": {
    "build": {
      "dependsOn": ["^build"],
      "outputs": [".next/**", "dist/**"]
    },
    "dev": { "cache": false, "persistent": true },
    "test": { "dependsOn": ["^build"] },
    "typecheck": { "dependsOn": ["^build"] }
  }
}
```

Vercel auto-detects Turborepo, enables remote caching, and only rebuilds changed packages.

## CI/CD

| Trigger | Action |
|---------|--------|
| Push to `main` | Vercel auto-deploys affected zones (Turborepo change detection) |
| Push to `main` (services/* or packages/db/*) | Railway workflow deploys API/workers |
| PR opened | Vercel creates preview deployment per affected zone |
| Manual | Railway dashboard for backend ad-hoc deploys |

## DNS Routing

| Domain | Target |
|--------|--------|
| `playaos.app` / `www` | Vercel — Marketing (Astro) |
| `app.playaos.app` | Vercel — Platform container |
| `{slug}.playaos.app` | Vercel — Portal container (wildcard) |
| `api.playaos.app` | Railway — API service |

## Repo + Project Setup

- **1 GitHub repo** — `feeling-mindful/playa-os` (monorepo)
- **~28 Vercel projects** — each linked to the same repo with a different "Root Directory"
- **Vercel Pro plan** ($20/mo) includes unlimited projects
- **Turborepo remote caching** — Vercel auto-detects changes, only builds affected projects
- Zones are separate Vercel projects that compose under the container's domain via rewrites

## Adding a New Zone

1. Create `apps/portal-admin-{name}/` with `package.json`, `next.config.ts` (set `basePath`), `src/app/`
2. Add rewrite rule to container's `next.config.ts`
3. Add nav item config for `@playa-os/ui` sidebar
4. Create Vercel project linked to the directory
5. Deploy — Turborepo handles build orchestration

## Key Architectural Rules

1. **One micro-app per top-level pathname** — `/admin/shifts` = `portal-admin-shifts`
2. **Zones never duplicate layout** — import `ShellLayout` from `@playa-os/ui`
3. **Zones never touch the DB** — all data through `@playa-os/api-client`
4. **Zones never implement auth** — use `@playa-os/auth` (wraps Clerk, Cognito fallback preserved)
5. **Backend stays on Railway** — API, workers, databases
6. **All frontends on Vercel** — platform, portal zones, marketing
7. **Turborepo orchestrates everything** — remote caching, change detection, build order
