# Portal Extraction Phase 2 — `(portal)` → `apps/portal/` Design

**Status:** Spec — awaiting implementation plan.
**Worktree:** `.worktrees/portal-extraction-phase-2`
**Branch:** `nick/portal-extraction-phase-2`
**Predecessor:** Phase 1 (PR #277) extracted `(platform)` → `apps/platform/`.

## Goal

Move the working Next.js `(portal)` route group from `src/app/(app)/(portal)/` to `apps/portal/src/app/` so `{slug}.playaos.app` (already wired to the `playa-os-portal` Vercel project) serves the real camp portal instead of TODO stubs. Mirror Phase 1's "extract, prove, then cut over" pattern at ~15× the surface area (387 portal files vs Phase 1's 26 platform files).

## Architecture

Three independent Next.js apps share three workspace packages.

```text
Before                         After (end of PR3)
──────                         ───────────────────
src/                           src/                          ← marketing + public + auth only
├── app/(app)/(portal)/        ├── app/(app)/(public)/
├── lib/* (40+ subdirs)        ├── app/(app)/(auth)/
├── components/                └── (portal route group DELETED)
└── hooks/

apps/portal/ (TODO stubs)      apps/portal/                  ← serves prod portal
                               ├── src/app/admin/*
                               └── src/app/member/*

                               packages/portal-data/         ← queries, actions, drizzle wrappers
                               packages/portal-ui/           ← MembersTable, PaymentForm, etc.
                               packages/portal-infra/        ← invalidate, realtime, errors, storage
```

Root `src/` keeps serving prod portal traffic until PR3's atomic cutover. `apps/portal/` builds against Vercel preview deploys throughout PR1 and PR2; final cutover is a single domain swap on the `playa-os-portal` Vercel project plus deletion of `src/app/(app)/(portal)/`.

## Workspace package decomposition

**3 packages — `portal-data` / `portal-ui` / `portal-infra`.**

Decision rationale:
- Phase 1's single-package extraction (`@playa-os/casl`) worked well; 3 packages is 3× that scale, not 25×.
- Per-package overhead is real: each new package adds `package.json` + `tsconfig.json` + `src/index.ts` plus a `transpilePackages` entry and a `tsconfig.references` entry. 3 packages keeps the manifest churn bounded; 25 would explode it.
- Mental model (data / UI / infra) is universal and unambiguous for grep-time picking.
- Not a permanent commitment — sub-splitting `portal-data` into `payments`/`shifts`/etc. later is mechanical if a third app needs a tighter slice.

### `packages/portal-data/`

| Source | Destination |
|---|---|
| `src/lib/queries/*` | `packages/portal-data/src/queries/` |
| `src/lib/applications/*` | `packages/portal-data/src/applications/` |
| `src/lib/payments/*` | `packages/portal-data/src/payments/` |
| `src/lib/shifts/*` | `packages/portal-data/src/shifts/` |
| `src/lib/scheduling/*` | `packages/portal-data/src/scheduling/` |
| `src/lib/billing/*` | `packages/portal-data/src/billing/` |
| `src/lib/onboarding/*` | `packages/portal-data/src/onboarding/` |
| `src/lib/documents/*` | `packages/portal-data/src/documents/` |
| `src/lib/contracts/*` | `packages/portal-data/src/contracts/` |
| `src/lib/signatures/*` | `packages/portal-data/src/signatures/` |
| `src/lib/email/*` (notification dispatch) | `packages/portal-data/src/email/` |
| `src/lib/notifications/*` (write-side) | `packages/portal-data/src/notifications/` |
| `src/lib/meetings/*` | `packages/portal-data/src/meetings/` |
| `src/lib/calendar/*` | `packages/portal-data/src/calendar/` |
| `src/lib/embed/*` (embed-data) | `packages/portal-data/src/embed/` |
| `src/lib/camp-list/*` | `packages/portal-data/src/camp-list/` |

Server actions, query helpers, dispatch wrappers. Consumers: route handlers in `apps/portal/src/app/`, server components.

Depends on: `@playa-os/db`, `@playa-os/casl`, `@playa-os/auth`, `portal-infra`.

### `packages/portal-ui/`

| Source | Destination |
|---|---|
| `src/components/admin/*` | `packages/portal-ui/src/admin/` |
| `src/components/member/*` | `packages/portal-ui/src/member/` |
| `src/components/shelters/*` | `packages/portal-ui/src/shelters/` |
| `src/components/payments/*` | `packages/portal-ui/src/payments/` |
| `src/components/data-table/*` | `packages/portal-ui/src/data-table/` |
| `src/components/inline-edit/*` | `packages/portal-ui/src/inline-edit/` |
| `src/components/content-editor/*` | `packages/portal-ui/src/content-editor/` |
| `src/components/dashboard/*` | `packages/portal-ui/src/dashboard/` |
| `src/components/documents/*` | `packages/portal-ui/src/documents/` |
| `src/components/gates/*` | `packages/portal-ui/src/gates/` |
| `src/components/admin-nav.tsx`, `feature-flag-gate.tsx`, `feature-gate.tsx` | `packages/portal-ui/src/` |
| `src/components/__snapshots__/` | (re-anchored to portal-ui's vitest dir) |

Portal-specific feature components built on top of `@playaos/ui-kit` primitives. NOT generic — primitives stay in `@playaos/ui-kit`. The notification toast component moves here even though the dispatch logic moves to `portal-data` — that's the one cross-concern split called out in the design notes.

Depends on: `@playaos/ui-kit`, `portal-data` (for hooks/types), `portal-infra` (for cache helpers).

### `packages/portal-infra/`

| Source | Destination |
|---|---|
| `src/lib/cache/*` (`invalidate.*`) | `packages/portal-infra/src/cache/` |
| `src/lib/errors/*` (`logError`, `Result`, etc.) | `packages/portal-infra/src/errors/` |
| `src/lib/embed/auth.ts` | `packages/portal-infra/src/embed/auth.ts` |
| `src/lib/storage/*` (presigned URLs, Supabase Storage helpers) | `packages/portal-infra/src/storage/` |
| `src/hooks/use-realtime-*` | `packages/portal-infra/src/realtime/` |
| `src/lib/queue/*` | `packages/portal-infra/src/queue/` |
| `src/lib/services/*` | `packages/portal-infra/src/services/` |
| `src/lib/api/*` (api-route shared helpers) | `packages/portal-infra/src/api/` |
| `src/lib/csv/*` | `packages/portal-infra/src/csv/` |
| `src/lib/crypto/*` | `packages/portal-infra/src/crypto/` |
| `src/lib/preferences/*` | `packages/portal-infra/src/preferences/` |

Glue layer: cache invalidation, error helpers, realtime subscriptions, storage URL signing, embed auth. No business logic; no domain types.

Depends on: `@playa-os/db`, `@playa-os/auth`.

### Cross-package dependency graph

```text
@playaos/ui-kit         ← already exists (primitives + tokens)
       ▲
       │
portal-ui ──depends_on──▶ portal-data ──depends_on──▶ portal-infra
                                                            ▲
                                                            │
                                                       @playa-os/db
                                                       @playa-os/casl
                                                       @playa-os/auth
```

One-way edges. Lint rule in PR1 to enforce (`eslint-plugin-import` with `no-restricted-paths`, or a Biome rule equivalent).

## Bundle composition (3 PRs)

### PR1 — Admin extraction + package scaffolding

**Scope (~250 files):**
1. Scaffold all 3 packages: `package.json`, `tsconfig.json`, `src/index.ts`, vitest config, entry in root `pnpm-workspace.yaml` and `apps/portal/next.config.mjs` `transpilePackages`.
2. Move all `src/lib/*` into the appropriate package; convert each `src/lib/{subdir}/` to a thin re-export shim: `export * from "@playa-os/portal-{data|ui|infra}/{subdir}"`. Root `src/` keeps building unchanged.
3. Move `src/components/*` portal-relevant subdirs into `packages/portal-ui/`; same shim pattern.
4. Move `src/hooks/use-realtime-*` into `packages/portal-infra/`; same shim.
5. Copy 30 admin features from `src/app/(app)/(portal)/admin/*` → `apps/portal/src/app/admin/*` with import paths rewritten to `@playa-os/portal-{data|ui|infra}/*`.
6. Verify both apps build green; `playa-os-portal` preview deploy renders all admin routes.

**Verification:**
- `pnpm --filter @playa-os/portal-data test`
- `pnpm --filter @playa-os/portal-ui test`
- `pnpm --filter @playa-os/portal-infra test`
- `pnpm --filter @playa-os/portal build` — clean.
- `pnpm test` (root) — still green.
- `pnpm typecheck:all` — clean.
- Visit preview-deploy URL `/admin/members`, `/admin/payments`, `/admin/shifts` — render and interact.

### PR2 — Member extraction

**Scope (~100 files):**
1. Any portal lib/component/hook code not pulled in by PR1 moves now (smaller — most member features reuse PR1's library work).
2. Copy 19 member features from `src/app/(app)/(portal)/member/*` → `apps/portal/src/app/member/*`.

**Verification:**
- Both app builds green.
- Visit preview-deploy URL `/member/dashboard`, `/member/profile`, `/member/shelter`, `/member/shifts` — render and interact.

### PR3 — Cleanup + production cutover

**Scope (~50 deletions + DNS):**
1. Finalize `apps/portal/src/app/layout.tsx`, `error.tsx`, `forbidden.tsx`, `not-a-member.tsx`, `unauthorized.tsx`, `ability-provider.tsx` (already copied; this PR locks them as canonical).
2. Verify `apps/portal/src/middleware.ts` matches expected behavior (slug resolution, Clerk auth, x-org-host header forwarding).
3. **Domain swap:** detach `{slug}.playaos.app` wildcard from `playa-os` Vercel project; attach to `playa-os-portal`. Single change in Vercel UI; reversible in seconds.
4. Delete `src/app/(app)/(portal)/*` from root.
5. Delete all re-export shims from `src/lib/*`, `src/components/*`, `src/hooks/use-realtime-*`. Root `src/` is now marketing + public + auth only.
6. Update root `src/proxy.ts` if any portal-specific routing needs adjustment (shouldn't — middleware lives in apps/portal now).
7. Update `CLAUDE.md` to reflect the new layout (root `src/` is no longer "the portal app").

**Verification:**
- `{slug}.playaos.app/admin/dashboard` renders the same content as before, served by `apps/portal/`.
- `pnpm test` from root no longer includes `(portal)` tests (they live in the packages now).
- Vercel function logs on `playa-os-portal` show traffic; logs on `playa-os` show only marketing + auth + public routes.

## Data flow (unchanged)

Route handler in `apps/portal/src/app/admin/{feature}/page.tsx` → server action imported from `@playa-os/portal-data/{feature}` → drizzle query (`orgId`-scoped per CLAUDE.md multi-tenancy rules) → render in `@playa-os/portal-ui/{feature}` component. Same shape as today; only import paths shift.

## Error handling (unchanged)

`withErrorHandling()` moves from `src/lib/errors/handler.ts` → `@playa-os/portal-infra/errors`. Server actions still wrap with it, return `Result<T>`, call `requireOrgContext()`. API routes still use `apiError()`. Client uses `logError()` from `@playa-os/portal-infra/errors`. Imports change; behavior identical.

## Testing strategy

| Layer | What runs |
|---|---|
| Per-package unit | `pnpm --filter @playa-os/portal-data test` (and `-ui`, `-infra`). Tests next to source per package. |
| Per-app integration | `pnpm --filter @playa-os/portal test` — verifies extracted code still composes correctly through the import boundary. |
| Cross-cutting | Root `pnpm test` continues to run all currently-existing portal tests until PR3 deletes the shim layer. After PR3, root only runs marketing + public + auth tests. |
| E2E | Playwright suites tagged `.admin.spec.ts` / `.member.spec.ts` keep running against the same URLs. Pre-cutover served by root `src/`; post-cutover served by `apps/portal/`. URLs and selectors are unchanged across the transition. |

## Burn-in + rollback

- **PR1 and PR2 do not change prod routing.** They land in main; root `src/(portal)` keeps serving traffic. `apps/portal/` builds preview deploys on every push — that's where new code is verified.
- **PR3 changes one Vercel domain attachment.** Rollback = re-attach the wildcard to `playa-os` in the Vercel UI. Reversible in seconds, no code revert needed.
- **If rollback comes after PR3's deletion commit is merged:** revert the deletion commit + DNS revert. Root `src/(portal)` is in main's git history until PR3 deletes it; `git revert` brings it back atomically.

## Workspace package CI

Each new package needs:
- `package.json` with `"private": true`, `"main": "./src/index.ts"`, `"types": "./src/index.ts"` (or compiled `dist/` if we publish — initial decision: source-only, no build step, since they're internal consumers).
- `tsconfig.json` extending `packages/tsconfig.base.json`.
- Entry in root `pnpm-workspace.yaml`.
- Entry in `apps/portal/next.config.mjs` and `apps/platform/next.config.mjs` `transpilePackages` array.
- Vitest config inheriting root settings.
- Per CLAUDE.md, `apps/auth/vitest.config.ts` uses `environment: "node"` — `portal-infra` tests that touch `window`/`sessionStorage` need a `// @vitest-environment jsdom` pragma.

## Linear sync

- Parent issue `PLA-XXX: Portal extraction Phase 2 — (portal) → apps/portal/` with this spec as the body.
- Three sub-issues, parent-linked:
  - `PLA-XXX+1: Phase 2 PR1 — Admin extraction + package scaffolding`
  - `PLA-XXX+2: Phase 2 PR2 — Member extraction`
  - `PLA-XXX+3: Phase 2 PR3 — Cleanup + cutover`
- Sync to "In Progress" on PR1 branch creation; sub-issues "In Progress" as each PR opens.

## Out of scope (explicit)

- Phase 3: migrate `apps/marketing/` (Astro) into root `src/` — separate plan after Phase 2 lands.
- Rewriting any extracted package to use the API client instead of direct Drizzle. Same reasoning as Phase 1: parity-port-first, optimize later.
- Decomposing `portal-data` further (e.g., into `payments`, `shifts`, etc.). Reasoning above; revisit only when a third consumer materializes.
- Sentry wiring on the workspace packages. They emit `logError()` like today; whatever Sentry config exists at the app level catches it.

## Risks + mitigations

| Risk | Mitigation |
|---|---|
| Shim layer drifts during PR1 review window (root `src/lib/X` modified by a parallel PR) | PR1 includes a lint rule blocking direct writes to `src/lib/*` files that have been moved to packages. Drift fails CI. |
| `apps/portal` preview deploy can't fully simulate prod (Supabase RLS, Clerk session) | Preview deploys already get scoped Clerk + Supabase env vars per branch. Phase 1 proved this works for `apps/platform`. |
| 250-file PR1 is too large to review thoroughly | The 250 files are MOSTLY moves (no logic changes). Reviewer focuses on (a) the package scaffolding, (b) the import-path rewrites in the new `apps/portal/src/app/admin/*` files, (c) the shim files. Pure moves can be eyeballed quickly. |
| Vercel domain swap during peak hours surprises users | Time the PR3 merge to a low-traffic window. The swap takes ~5s; failure mode is "users see the old TODO stubs from apps/portal momentarily" — non-destructive. |
| A subdir lands in the wrong package | Lint rule enforces the dependency graph (portal-ui → portal-data → portal-infra). Cycles fail CI. Mis-placement is a renaming, not a data-loss event. |
