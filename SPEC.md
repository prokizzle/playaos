# SPEC

## §G GOAL
end-state mono layout:
- **portal** (camp admin + member) → `apps/portal/` deploy `playa-os-portal` on `{slug}.playaos.app`
- **marketing** (apex site) → root `src/` Next.js deploy `playa-os` on `playaos.app` / `www` after Phase 3 rewrites Astro `apps/marketing/`
- **platform** → `apps/platform/` deploy `playa-os-platform` on `app.playaos.app`
- **auth** → `apps/auth/` deploy `playa-os-auth` on `auth.playaos.app`

Phase 2 (this spec): move `(portal)` routes + shared portal libs from root → `apps/portal` + `@playa-os/portal-{auth,data,ui,infra}` slice-by-slice, preserve parity, shrink root.
Phase 3 (after T66/T67 prod gate): Astro marketing → Next.js in root `src/`, retire `apps/marketing/`.

## §C CONSTRAINTS
- pnpm workspace mono. each deployable owns its Next.js app (`apps/{portal,platform,auth}` + root `src/` for marketing).
- workspace pkgs: `@playa-os/{db,casl,auth,portal-auth,portal-infra,portal-data,portal-ui,shared}`, `@playaos/{ui,ui-kit,ui-default,api-client}`.
- Clerk auth. drizzle ORM. Supabase Postgres.
- root `src/` end-state: marketing + `(public)` + `(auth)` shims only. ⊥ `(portal)` route group, ⊥ portal-only lib after cutover.
- each portal slice deletes nothing in root until matching `apps/portal` route verified prod (manual gate).
- marketing rewrite uses `@playaos/ui-kit` `<Canvas>` + `page_blocks` (PLA-436). ! third-party CMS.
- ! reintroduce CMS (Storyblok/Sanity/Payload).
- ! commit Co-Authored-By lines.
- biome 2sp 120c double-quote. tsconfig path `@/*` per-app local.
- vercel: portal=`playa-os-portal`, platform=`playa-os-platform`, auth=`playa-os-auth`, marketing apex=`playa-os` (root). `playa-os-marketing` retired after Phase 3 cutover.

## §I INTERFACES
- web portal: `https://{slug}.playaos.app/{admin,member}/*` → `apps/portal`. middleware sets `x-org-host: {slug}.playaos.app` (full hostname, ! port).
- web marketing: `https://playaos.app/` & `https://www.playaos.app/` → root `src/` Next.js `(marketing)/*` (Phase 3). legacy `/m` → `/` redirect. org camp landing: subdomain `/` rewrites to `/camp`. `apps/marketing` Astro retired in T73.
- web platform: `https://app.playaos.app/*` → `apps/platform`.
- web auth: `https://auth.playaos.app/*` → `apps/auth`.
- pkg: `@playa-os/portal-data/*` ! relative imports inside. `@playa-os/portal-infra/*` same.
- pkg exports: `@playa-os/db` → `.`, `./schema`, `./client`, `./queries`, `./plans`, `./relations`, `./schemas`. `@playa-os/casl` → `.` only (sub-paths blocked).
- env: `NEXT_PUBLIC_BASE_DOMAIN` (default `playaos.app`). `DEV_ORG_SLUG` (default `dev`). `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` shared across all Clerk projects.
- portal auth: `@playa-os/portal-auth` (`requireOrgContext`, `requireAdminContext`, `requirePortalAuth`). org resolution: `@/lib/org-context` in apps/portal.
- ci guard: `git grep -nE '(from|import)[[:space:]]*\(?[[:space:]]*["'\'']@/' -- 'packages/portal-{infra,data,ui}/src/**/*.{ts,tsx}'` → 0 matches. (`-E` because default git grep is BRE; bracket-quote escape per the actual workflow at `.github/workflows/ci.yml`.)

## §V INVARIANTS
- V1: ∀ tenant-scoped query → `eq(table.orgId, orgId)` in WHERE & JOIN
- V2: admin server actions/routes → `requireAdminContext()` ! `requireOrgContext()`
- V3: year ! derived from data (`Number(date.slice(0,4))`) ! `new Date().getFullYear()` for route-scoped queries
- V4: cache invalidation → `invalidate.*` from `@playa-os/portal-infra/cache` only. ⊥ direct `revalidatePath()` outside that file.
- V5: extracted pkg src ⊥ imports `@/*` (root-app alias). relative or workspace pkg only.
- V6: extracted pkg ⊥ self-references own pkg name. relative imports inside same pkg.
- V7: `notifyAdminsOfMemberChange` & role-targeted `sendPush` ! orgId arg
- V8: ~~`upsertCampYear` cross-tenant guard~~ → resolved T64 (`member_camp_years_user_id_year_org_id_key`)
- V9: `getDefaultOrgId()` ⊥ used in tenant-scoped paths. logError on fallback.
- V10: `packages/portal-auth/src/clerk.ts` `requireAdminContext` ! filter empty-string `adminRoles` before `length > 0`
- V11: middleware forward `x-org-host` = hostname (no port). `*.${BASE_DOMAIN}` → full hostname. localhost → `${DEV_ORG_SLUG}.${BASE_DOMAIN}`.
- V12: ~~`ResolvedOrg.plan` non-null~~ → removed with the plan model (2026-12-25)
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
T28|x|extract admin/email (page+history+templates+preview) → apps/portal|V1,V2,V3,I.web
T29|x|extract admin/payments → apps/portal (slice only; billing-year migration deferred to follow-up)|V1,V2,I.web
T30|x|extract admin/checkin → apps/portal|V1,V2,I.web
T31|x|extract admin/dashboard → apps/portal|V1,V2,V3,V4,I.web
T32|x|extract admin/tasks → apps/portal — page, actions, components, GET/POST /api/admin/tasks (PR #359)|V1,V2,I.web
T33|x|extract admin/documents → apps/portal — page, actions, signatures, upload, signed-pdf API; waiver-builder → T68 (PR #360)|V1,V2,I.web
T34|x|extract admin/inventory → apps/portal|V1,V2,I.web
T35|x|extract admin/shifts → apps/portal|V1,V2,V3,I.web
T36|x|extract admin/bookkeeping → apps/portal|V1,V2,I.web
T37|x|extract admin/kitchen → apps/portal|V1,V2,I.web
T38|x|extract admin/vendors → apps/portal|V1,V2,I.web
T39|x|extract admin/applications → apps/portal|V1,V2,V7,I.web
T40|x|extract admin/accounts → apps/portal|V1,V2,I.web
T41|x|extract admin/members → apps/portal|V1,V2,V7,V8,I.web
T42|x|extract admin/settings → apps/portal (largest: 57 files)|V1,V2,V4,I.web
T43|x|extract member routes → apps/portal (mirror of admin set)|V1,V2,V3,V7,I.web
T44|x|extract `@/lib/auth/clerk` → workspace pkg (drop apps/portal local stub)|V5,V6,V10
T45|x|extract `@/lib/email/*` → portal-data/email or pkg|V5,V6
T46|x|extract `@/lib/gates/*` → pkg|V5,V6
T47|x|extract `@/lib/google/*` → pkg (constants/errors/config/tokens/scopes/contacts done in T13; calendar/drive/rate-limit/actions remain)|V5,V6,V9
T48|x|extract `@/lib/scheduling/*` → pkg|V5,V6
T49|x|extract `@/lib/services/*` → pkg|V5,V6
T50|x|extract `@/lib/analytics/*` → pkg|V5,V6
T51|x|extract `@/lib/firebase/*` → pkg|V5,V6
T52|x|extract `@/lib/settings/*` → pkg|V5,V6
T53|x|extract `@/lib/sheetdb/*` → pkg|V5,V6
T54|x|extract `@/lib/camp-services/*` → pkg|V5,V6
T55|x|extract `@/lib/ai/*` → pkg|V5,V6
T56|x|extract `@/lib/crowded/*` → pkg|V5,V6
T57|x|extract `@/lib/tasks/*` → pkg|V5,V6
T58|x|extract `@/components/admin/*` → portal-ui|V5,V6
T59|x|extract `@/components/data-table/*` → portal-ui|V5,V6
T60|x|extract `@/components/ui/*` → portal-ui (consolidate w/ apps/portal local stubs)|V5,V6
T61|x|extract `@/hooks/use-data-table-instance` → portal-ui/hooks|V5,V6
T62|x|migrate root middleware to apps/portal exclusively. delete root portal routing.|V11,I.web
T63|x|migrate `apps/auth` Clerk shared-key audit (loop-counter coverage) (PR #357)|I.env
T64|x|DB migration: widen `member_camp_years_user_id_year_key` to include `org_id` (PR #358)|V8
T65|x|drop apps/portal local stubs after `@playa-os/portal-auth` pkg lands|V10,T44
T66|x|delete root `src/app/(app)/(portal)/admin/*` after all slices verified prod|I.web,§G
T67|x|delete root `src/app/(app)/(portal)/member/*` after T43 verified prod|I.web,§G
T68|x|extract admin/documents/waiver-builder → apps/portal (T33 straggler)|V1,V2,I.web
T69|x|delete root portal lib shims re-exports after T66/T67 (grep-clean `@/lib/*` portal-only) (PR #365)|V5,§G
T70|x|port `PageCanvas` + `loadPageBlocks` from apps/marketing → root src Next.js (PR #366)|§G
T71|x|rewrite marketing pages (/, /pricing, /features, /about, 404) Astro → root src Next.js (PR #367)|§G
T72|x|root proxy: serve marketing at `/` without `/m` rewrite; auth routes → platform redirect unchanged (PR #368)|§G
T73|x|decommission `apps/marketing/` Astro app + drop `playa-os-marketing` CI/Vercel after prod verify (PR #368)|§G
T74|x|delete root `(external)/marketing-page` stub after T71 parity (PR #368)|§G

## §B BUGS
id|date|cause|fix
