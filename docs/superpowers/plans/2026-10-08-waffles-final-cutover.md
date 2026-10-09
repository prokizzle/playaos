# Waffles Final Cutover Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete the Waffles web migration with one coordinated PR in each repository.
**Architecture:** Reuse PlayaOS domain logic through verified member-bound v1 operations and typed client methods. Finish Waffles facade callers and explicit dispositions; preserve legacy branches and isolate existing mobile clients on a legacy deployment. Batch source, docs and verification before review.
**Tech Stack:** Next.js 16, Hono OpenAPI, Drizzle/Supabase, pnpm, Vitest, React Query, Biome.
**Spec:** ../specs/2026-10-08-waffles-final-cutover-design.md

## Global Constraints

- Two repository PRs; no separate feature/docs PRs. Use gh. No drafts or force/admin merges.
- Existing Waffles appearance stays intact. Marketing/Sanity stays.
- Every PlayaOS request binds org credential plus verified member token; no legacy DB fallback or org-only request client.
- Container ownership is account-global; placement year is explicit. Drop transport/order metadata and report all approved losses.
- Poll every 15 seconds only while visible; refresh on focus/reconnect and after writes. Preserve legacy subscriptions on legacy.
- Global account deletion requires explicit user confirmation across camps and sole-owner protection. Account id comes from a verified session.
- Keep mobile on separately configured legacy hosting/services; do not delete the old project. Verify actual installed-client routing before web flip.
- No further routine permission questions: user supplied standing approval. Destructive production decommission remains outside scope.

## Review Focus

- Cross-account container ids and imported identities must never move/delete someone else's packing.
- Missing/invalid PlayaOS bearer must not fall back to legacy or org-only authorization.
- Multi-camp deletion must be explicit, fail safely on sole ownership, and not leave partial cleanup mislabeled as success.
- Polling must stop when hidden/unmounted, recover after reconnect, and see writes from a second session.
- Storage/import reruns must not corrupt paths, duplicate placements, or silently drop source rows.

### Task 1: Packing API and published client (controller)

**Files:** services/api/src/routes/v1/packing-organizer.ts; packing.ts; __tests__/packing-organizer.test.ts; packages/api-client/src/client.ts, types.ts, client.test.ts; regenerated apps/docs/openapi.json/navigation/MDX.
**Interfaces:** packing.containers.list/create/update/remove; packing.placements.list/place/unpack. Reuse listContainersWithCounts/createContainer/updateContainer/deleteContainer/listPackingByPlacement/placePackingItem/unpackPackingItem from @playa-os/db. Container payload uses description mapped to domain notes; placement payload {slug,containerId,year}.
- [ ] Write and run failing route/client tests for member-bound CRUD, scope rejection, malformed ids, cross-owner writes and placement years.
- [ ] Implement OpenAPI routes behind existing packing member middleware; validate slugs and use existing domain logic.
- [ ] Add typed client methods/types and regenerate API docs after all API tasks land.
- [ ] Run route/client suites, type checks and API build; commit owned files.

### Task 2: Packing import and storage manifest (migration worker)

**Files:** apps/platform/src/lib/migration-*; wafw-default-mapping.ts and tests; new resumable storage manifest module/tests; relevant migration docs.
**Interfaces:** Global-account targets containers and packing_item_placements; durable auth/id map supplies supabase_user_id. Storage copy reports source/destination/checksum/status and field rewrites.
- [ ] Write/run failing tests for identity mapping, source-year preservation, empty bins, missing slugs, reruns and source-object failures.
- [ ] Extend supported target schema/validation/execution for global accounts without weakening tenant org stamping.
- [ ] Implement copy-and-rewrite manifest with checksum/download verification and durable resumability; preserve source.
- [ ] Report approved metadata/year-visibility losses and skipped placements. Verify tests and platform build; commit owned files only.

### Task 3: Supported global self-service deletion (deletion worker)

**Files:** packages/portal-data/src/members/delete-account.ts and tests; apps/portal/src/app/member/settings/account/deletion UI/action/page and tests; needed auth/global schema cleanup references.
**Interfaces:** deleteOwnAccount(verifiedSupabaseUserId) -> real result; explicit global scope/confirmation. Never accept account ownership from client input. Auth is removed only after supported DB cleanup succeeds; protect sole org owners/admins.
- [ ] Audit actual FK/storage/auth relationships; write/run failing tests for unauthorized identity, multiple camps, sole ownership, partial failure and successful session revocation.
- [ ] Implement actual deletion with fail-safe cleanup and visible errors. Do not reuse single-camp legacy cascades blindly.
- [ ] Wire confirmed self-service UI at /member/settings/account, typed action props and success sign-out.
- [ ] Run whole affected account/auth suites and portal build; report exact supported URL, remaining operational requirements and owned commits.

### Task 4: Seven-tab export and operations readiness (export worker)

**Files:** services/api/src/routes/v1/sheetdb.ts and tests; portal export action/page; scripts/runbook verification for Google reconnect, legacy functions/jobs, provider ownership, member notice and rehearsal reports.
**Interfaces:** POST /admin/bookkeeping/sheets/sync -> SheetdbSyncResult {year,tabs}; verified admin + write scope, per-org Vault config. Controller owns client.ts/types.ts/index.ts mounts.
- [ ] Write/run failing tests proving all seven tabs, authorization, org isolation and partial-failure messages.
- [ ] Expose existing syncGoogleSheets(orgId); switch portal's two-tab operation to supported seven-tab service.
- [ ] Provide configuration/verification operations without leaking credentials or performing destructive provider/DB changes prematurely.
- [ ] Inventory seven legacy edge-function equivalents and required mobile exceptions; record concrete rehearsal/Google/job/provider acceptance outputs.
- [ ] Run route/export suites and affected builds; send mounting/client contracts to controller; commit owned files.

### Task 5: Waffles page/action completion (page worker)

**Files:** src/app pending admin/member/public-chrome pages/actions; facade domain modules required by those pages; focused tests. Excludes all api routes, realtime hooks, pack-organizer and sheets-actions (owned elsewhere).
**Interfaces:** existing requirePlayaosMember/Admin and getPlayaos token-bound domain API. Every pending page gets real swap or verified portal link-out; actions get real swap or explicit refusal only for an agreed linked-out feature.
- [ ] Write/run failing PlayaOS render/action tests with legacy factories throwing to reveal accidental access.
- [ ] Remove legacy auth/profile/side reads from already migrated pages; finish remaining supported facade consumers.
- [ ] Apply justified verified link-outs for unsupported portal-owned screens, preserve legacy behavior, and keep appearance.
- [ ] Supply exact pending guard entries now resolved; controller edits central guard and docs.
- [ ] Run affected page/action/domain suites, type checks and build; commit owned files only.

### Task 6: Waffles bearer and visible-page polling (auth/realtime worker)

**Files:** src/app/api/member/**, api/admin/**; src/hooks/use-realtime*; admin application use-realtime-application.ts; client member-query/photo-gallery polling; relevant auth helpers/tests. Excludes page server modules and central client/domain packing files.
**Interfaces:** getPlayaosBearerMember(Request); existing member/admin domain operations; 15000ms visible-only polling with cleanup/focus/reconnect and local-write invalidation.
- [ ] Write/run failing bearer tests with legacy factories throwing, preserving existing mobile response contracts and 401/403 semantics.
- [ ] Finish PlayaOS branches before legacy authentication; eliminate fallback and unreachable/broken data mappings.
- [ ] Replace silent legacy realtime on PlayaOS with accepted polling; avoid unsupported event/heartbeat facades.
- [ ] Test visibility, cleanup, reconnect, write refresh, second-session updates; identify remaining mobile-host operational gates.
- [ ] Run affected bearer/realtime suites and type checks; report resolved pending entries; commit owned files.

### Task 7: Waffles organizer/export integration and guard completion (controller)

**Files:** src/lib/playaos/domains/packing*.ts; client.ts domain wiring; member/pack-organizer page/actions/components; admin/bookkeeping/exports/sheets-actions.ts; legacy-db.guard.test.ts; docs/api/README.md and runbook.
**Interfaces:** Task 1 published methods and Task 4 seven-tab operation. Waffles uses only the released version after API PR merge; use built local package for pre-push integration verification.
- [ ] Write/run failing organizer/export tests and prove no legacy clients are created under PlayaOS.
- [ ] Swap container/placement UI/actions, remove unsupported transport/order controls only in PlayaOS, preserve legacy paths.
- [ ] Swap seven-tab export; update actual deletion URL and verified destination links.
- [ ] Remove every genuinely resolved PENDING_DISPOSITION entry, strengthen tests for actual branch behavior, and leave no unsafe allowlist growth.
- [ ] Update Context Mesh, ADR outcomes, runbook/mobile isolation and parity ledger in this same PR.

### Task 8: Integrated checks, two review rounds and production evidence (controller)

- [ ] Build packages then run full suites, root Biome/type checks/root build and all affected portal/platform/API builds; fix every failure. Run local RLS tests for touched DB/schema paths.
- [ ] Run two snapshot rehearsals with counts/checksums, downloaded storage objects and member-bound read/write smoke tests; reconcile failed auth/owner rows.
- [ ] Perform one fresh whole-branch review per repo and one consolidated fix pass before opening ready PRs.
- [ ] Push/open PlayaOS PR with gh, resolve bot findings in consolidated passes, merge with green required checks, publish/verify api-client and adopt actual release in Waffles.
- [ ] Push/open Waffles PR with gh, resolve bot findings, merge with required checks green.
- [ ] Verify retained mobile host, Google reconnects, OAuth rehearsal/settings, export config, member notice and provider/job ownership before any production flag change.
- [ ] Perform authorized safe production cutover only when evidence is complete; begin 72h watch. Do not call elapsed observation or decommission complete early.
