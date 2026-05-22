# SPEC

## §G GOAL
move portal admin routes from root `src/app/(app)/(portal)/admin/*` → `apps/portal/src/app/admin/*` slice-by-slice ! preserve parity & shrink root.

## §C CONSTRAINTS
- pnpm workspace mono. apps/portal own Next.js 16 deployable.
- workspace pkgs: `@playa-os/{db,casl,auth,portal-infra,portal-data,portal-ui,shared}`, `@playaos/{ui,ui-kit,ui-default,api-client}`.
- Clerk auth. drizzle ORM. Supabase Postgres.
- root `src/` ! reduce monotone. each slice deletes nothing in root until apps/portal route verified prod (manual gate).
- ! reintroduce CMS (Storyblok/Sanity/Payload).
- ! commit Co-Authored-By lines.
- biome 2sp 120c double-quote. tsconfig path `@/*` per-app local.
- vercel projects: portal=`playa-os-portal`, platform=`playa-os-platform`, root=`playa-os`.

## §I INTERFACES
- web: `https://{slug}.playaos.app/admin/*` → apps/portal Next.js. middleware sets `x-org-host: {slug}.playaos.app` (full hostname, ! port).
- pkg: `@playa-os/portal-data/*` ! relative imports inside. `@playa-os/portal-infra/*` same.
- pkg exports: `@playa-os/db` → `.`, `./schema`, `./client`, `./queries`, `./plans`, `./relations`, `./schemas`. `@playa-os/casl` → `.` only (sub-paths blocked).
- env: `NEXT_PUBLIC_BASE_DOMAIN` (default `playaos.app`). `DEV_ORG_SLUG` (default `dev`). `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` shared across all Clerk projects.
- apps/portal stubs surface: `@/lib/auth/clerk` (`requireOrgContext`, `requireAdminContext`), `@/lib/auth/portal` (`requirePortalAuth`), `@/lib/org-context` (`resolveOrgFromHost`, `extractSubdomain`), `@/lib/utils` (`cn`), `@/components/ui/{card-section,section-card}`.
- ci guard: `git grep -nE '(from|import)[[:space:]]*\(?[[:space:]]*["'\'']@/' -- 'packages/portal-{infra,data,ui}/src/**/*.{ts,tsx}'` → 0 matches. (`-E` because default git grep is BRE; bracket-quote escape per the actual workflow at `.github/workflows/ci.yml`.)

## §V INVARIANTS
- V1: ∀ tenant-scoped query → `eq(table.orgId, orgId)` in WHERE & JOIN
- V2: admin server actions/routes → `requireAdminContext()` ! `requireOrgContext()`
- V3: year ! derived from data (`Number(date.slice(0,4))`) ! `new Date().getFullYear()` for route-scoped queries
- V4: cache invalidation → `invalidate.*` from `@playa-os/portal-infra/cache` only. ⊥ direct `revalidatePath()` outside that file.
- V5: extracted pkg src ⊥ imports `@/*` (root-app alias). relative or workspace pkg only.
- V6: extracted pkg ⊥ self-references own pkg name. relative imports inside same pkg.
- V7: `notifyAdminsOfMemberChange` & role-targeted `sendPush` ! orgId arg
- V8: `upsertCampYear` & cross-tenant upsert → fail-fast guard until DB unique index (user_id, year, org_id) lands
- V9: `getDefaultOrgId()` ⊥ used in tenant-scoped paths. logError on fallback.
- V10: `apps/portal/src/lib/auth/clerk.ts` `requireAdminContext` ! filter empty-string `adminRoles` before `length > 0`
- V11: middleware forward `x-org-host` = hostname (no port). `*.${BASE_DOMAIN}` → full hostname. localhost → `${DEV_ORG_SLUG}.${BASE_DOMAIN}`.
- V12: `ResolvedOrg.plan` non-null. default `"free"` when null.
- V13: open-redirect allowlist entries ! normalize via `new URL(value).origin`. protocol-strip regex ! anchored `/^https:/`.
- V14: each new slice PR → typecheck + root tests + apps/portal build all clean before merge

## §T TASKS
id|status|task|cites
T1|x|scaffold workspace pkgs (portal-infra, portal-data, portal-ui)|V5,V6
T2|x|extract errors/cache/api/csv/embed/queue/storage/supabase/crypto to portal-infra|V5
T3|x|extract queries/contracts/shifts/onboarding/meetings/calendar/camp-list/notifications/signatures/documents/waivers/config to portal-data|V5,V6
T4|x|add CI guard ` ! @/* imports in extracted pkg src`|V5
T5|x|merge PR #288 (scaffolding + admin extraction prep)|-
T6|x|extract admin/headcounts → apps/portal (PR #289)|V1,V2,V3,V7,V10,V11,V12,V13
T7|x|extract admin/reports → apps/portal (PR #290)|V1,V2,V3,I.web
T8|x|extract admin/audit → apps/portal (PR #291)|V1,V2,I.web
T9|x|extract admin/packing-list → apps/portal (PR #292)|V1,V2,V4,I.web
T10|x|extract admin/notifications → apps/portal (PR #293)|V1,V2,V4,V7,I.web
T11|x|extract admin/content → apps/portal|V1,V2,I.web
T12|x|extract admin/budget → apps/portal|V1,V2,V4,I.web
T13|x|extract admin/contacts → apps/portal (bundles google subset extraction)|V1,V2,V3,V5,V9,I.web
T14|x|extract admin/contacts-sync → apps/portal|V1,V2,V3,I.web
T15|x|extract admin/dues → apps/portal|V1,V2,I.web
T16|x|extract admin/tickets → apps/portal|V1,V2,V3,V4,V8,I.web
T17|x|extract admin/member-tags → apps/portal (incl. isUniqueViolation→pkg)|V1,V2,V4,V5,I.web
T18|x|extract admin/scholarships → apps/portal (bundles scholarship-sync → pkg)|V1,V2,V3,V4,I.web
T19|x|extract admin/drive → apps/portal (bundles google/drive → pkg)|V2,V5,I.web
T20|x|extract admin/export → apps/portal (bundles sheetdb → pkg)|V1,V2,V3,V5,I.web
T21|x|extract admin/logistics → apps/portal|V1,V2,V3,V7,I.web
T22|x|extract admin/bikes → apps/portal|V1,V2,V3,I.web
T23|x|extract admin/meetings → apps/portal|V1,V2,V3,I.web
T24|x|extract admin/sap → apps/portal|V1,V2,V3,I.web
T25|x|extract admin/calendar → apps/portal|V1,V2,V3,I.web
T26|x|extract admin/headcounts ! (done in T6) — skip|-
T27|x|extract admin/shelters → apps/portal|V1,V2,V3,I.web
T28|x|extract admin/email (page+history) → apps/portal; templates+preview+actions deferred|V1,V2,V3,I.web
T29|.|extract admin/payments → apps/portal — DEFERRED: ~1700 LOC bundle (actions+dialogs+roles.ts); revisit after billing-surface contracts land in @playa-os/portal-data|V1,V2,I.web
T30|x|extract admin/checkin → apps/portal|V1,V2,I.web
T31|.|extract admin/dashboard → apps/portal — DEFERRED: ~700 LOC + 6 sections + 7 vendored components/helpers (admin-stats, onboarding-checklist, card-section, table-section, alert-tile, onesignal-subscribe, onboarding/progress); revisit after components pkg lands|V1,V2,V3,I.web
T32|.|extract admin/tasks → apps/portal — DEFERRED: 1732 LOC + `@/lib/tasks/{categories,task-status-contract}`; revisit with task-contract pkg|V1,V2,I.web
T33|.|extract admin/documents → apps/portal — DEFERRED: ~1200 LOC + 3 vendored components (documents-table 162, upload-document-dialog 269, waiver-renderer) + `@/lib/waivers/{types,templates}`; waiver-builder slice needs AI surface contract|V1,V2,I.web
T34|.|extract admin/inventory → apps/portal|V1,V2,I.web
T35|.|extract admin/shifts → apps/portal|V1,V2,V3,I.web
T36|.|extract admin/bookkeeping → apps/portal|V1,V2,I.web
T37|.|extract admin/kitchen → apps/portal|V1,V2,I.web
T38|.|extract admin/vendors → apps/portal|V1,V2,I.web
T39|.|extract admin/applications → apps/portal|V1,V2,V7,I.web
T40|.|extract admin/accounts → apps/portal|V1,V2,I.web
T41|.|extract admin/members → apps/portal|V1,V2,V7,V8,I.web
T42|.|extract admin/settings → apps/portal (largest: 57 files)|V1,V2,V4,I.web
T43|.|extract member routes → apps/portal (mirror of admin set)|V1,V2,V3,V7,I.web
T44|.|extract `@/lib/auth/clerk` → workspace pkg (drop apps/portal local stub)|V5,V6,V10
T45|.|extract `@/lib/email/*` → portal-data/email or pkg|V5,V6
T46|.|extract `@/lib/gates/*` → pkg|V5,V6
T47|~|extract `@/lib/google/*` → pkg (constants/errors/config/tokens/scopes/contacts done in T13; calendar/drive/rate-limit/actions remain)|V5,V6,V9
T48|.|extract `@/lib/scheduling/*` → pkg|V5,V6
T49|.|extract `@/lib/services/*` → pkg|V5,V6
T50|.|extract `@/lib/analytics/*` → pkg|V5,V6
T51|.|extract `@/lib/firebase/*` → pkg|V5,V6
T52|.|extract `@/lib/settings/*` → pkg|V5,V6
T53|.|extract `@/lib/sheetdb/*` → pkg|V5,V6
T54|.|extract `@/lib/camp-services/*` → pkg|V5,V6
T55|.|extract `@/lib/ai/*` → pkg|V5,V6
T56|.|extract `@/lib/crowded/*` → pkg|V5,V6
T57|.|extract `@/lib/tasks/*` → pkg|V5,V6
T58|.|extract `@/components/admin/*` → portal-ui|V5,V6
T59|.|extract `@/components/data-table/*` → portal-ui|V5,V6
T60|.|extract `@/components/ui/*` → portal-ui (consolidate w/ apps/portal local stubs)|V5,V6
T61|.|extract `@/hooks/use-data-table-instance` → portal-ui/hooks|V5,V6
T62|.|migrate root middleware to apps/portal exclusively. delete root portal routing.|V11,I.web
T63|.|migrate `apps/auth` Clerk shared-key audit (loop-counter coverage)|I.env
T64|.|DB migration: widen `member_camp_years_user_id_year_key` to include `org_id`|V8
T65|.|drop apps/portal local stubs after `@playa-os/portal-auth` pkg lands|V10,T44
T66|.|delete root `src/app/(app)/(portal)/admin/*` after all slices verified prod|I.web
T67|.|delete root `src/app/(app)/(portal)/member/*` after T43 verified prod|I.web

## §B BUGS
id|date|cause|fix
