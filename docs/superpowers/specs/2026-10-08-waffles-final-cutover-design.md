# Finish the Waffles web cutover in two coordinated PRs

## Intended outcome

Finish the unfinished Waffles-to-PlayaOS web migration while minimizing review and CI cycles. One complete PlayaOS PR supplies the missing capabilities and rehearsable import tools; one complete waffles-admin PR consumes them. No small follow-up PRs for individual gates or documentation. Preserve the existing Waffles appearance and legacy rollback path.

This design executes accepted ADR-085/086/087/089/095/101/102/103. It does not authorize decommissioning the old project. The 72-hour observation period and human Google reconnect/dogfood work are production acceptance evidence, not things a code merge can establish.

## Confirmed gaps

- `waffles-admin/src/lib/playaos/legacy-db.guard.test.ts` lists 68 pending request paths. They include partly migrated pages, legacy-only admin/member pages, public session chrome, and bearer API handlers. Merely adding a backend call does not prove they stop accessing legacy data.
- The member packing router lacks container/placement endpoints. The account-owned domain exists behind `/api/public/packing`; the Waffles organizer currently refuses writes and is hidden on PlayaOS.
- The migration runner has no supported global-account container/placement target path or storage-copy manifest. ADR-103 approves dropped transport/order metadata, account-global container visibility (including empty bins), and reporting skipped placements without slugs.
- Seven-tab SheetDB generation/sync and Vault-backed per-org configuration exist, but the supported v1 trigger and consumer swap are absent. The portal's old two-tab sync is insufficient.
- `/member/settings/account` has no self-service deletion control. Legacy deletion deletes a single-project auth user; that code cannot be copied blindly into a multi-camp identity system.
- Legacy realtime channels do not see PlayaOS writes. Heartbeats or placeholder events cannot establish parity.
- Production readiness also includes OAuth rehearsal/settings, storage downloads, import reconciliation, Google reconnect/cron arming, provider ownership, edge-function disposition, and member notice.

## PR 1 — PlayaOS capabilities, migration and readiness

### Packing

Add OpenAPI member-authenticated `/api/v1/packing/containers` and `/packing/placements` operations, using the existing container/placement domain functions. Bind ownership to the verified member's Supabase user id; never accept ownership from input. Enforce read/write scopes, valid UUIDs, item identities, and explicit placement year. Preserve account-global container semantics. Add typed published client operations and regenerate OpenAPI/MDX/navigation before the first push.

Extend the WAFW mapping/validation/target/execution path to support containers and placements without applying `org_id` to global-account tables. Resolve source member identities through the durable auth/id map. Preserve names and placement year, use type `other`, and report transport/order/year-visibility losses and every skipped item. Test reruns, ownership, missing identities/slugs, conflicts, and placement/status consistency.

### Seven-tab export

Expose the existing `syncGoogleSheets(orgId)` through an authenticated admin v1 operation and typed client wrapper. Use the per-org Vault configuration, active camp year, and all seven existing tabs. Return completed tab counts and preserve actionable partial-failure errors. Provide a reviewed configuration/rehearsal path rather than inserting credentials in source or documentation.

### Account deletion

Provide a genuine supported self-service deletion flow, with explicit confirmation and verified current identity, not an inert settings link. Before implementation, settle the multi-camp deletion contract: deletion of the global identity affects other camp memberships, while camp-only removal must not be mislabeled as deletion of the entire account. Guard sole-owner/admin cases; enumerate and test FK cleanup and storage ownership; fail visibly rather than ignoring partial cleanup. Record the final supported URL and update all Waffles links.

### Storage and cutover verification

Implement a resumable copy-and-rewrite manifest using the durable id map. Inventory only the approved buckets/objects (do not migrate the retired listings feature), verify checksums/downloads, and rewrite the correct imported fields. Retain source objects and rollback evidence. Provide reproducible row-count/checksum and auth-reconciliation reports for two snapshot rehearsals.

Provide explicit operational inventory/verification for the seven legacy edge functions and their external schedules. Reuse existing PlayaOS jobs; arm Google token health only after prerequisites are satisfied and verify camp-calendar refresh separately. Existing mobile dependencies must be accounted for before retiring any worker or schedule they still need.

## PR 2 — waffles-admin complete consumer cutover

Adopt the published client version from PR 1. Finish the remaining facade call sites and page side reads, including application detail, bikes, documents, shelter, reports/headcounts, checklist, directory, important dates, meetings, referrals and public session chrome. Reuse domain operations and existing API projections; do not emulate Supabase query builders over REST.

Apply an explicit, tested swap/link-out/hide disposition to every remaining page, action, route and client component. Do not hide an established workflow merely to empty the guard list. Link-outs need an existing supported portal destination. Eliminate every pending guard entry only after its actual caller path is safe.

Swap the organizer onto container/placement operations and stop exposing unsupported transport/sort controls under PlayaOS. Preserve the legacy branch. Route seven-tab export through the new supported trigger. Update deletion links to the verified flow.

Finish bearer handlers with verified PlayaOS member/admin identity and their existing mobile response contracts. Keep request credentials bound to the member. Never fall back to an org-only client or legacy database after a PlayaOS authorization failure.

For live updates, the proposed replacement is 15-second polling while visible, immediate refresh after local writes, and refresh on focus/reconnect. Reuse React Query invalidation/router refresh as appropriate. Preserve the legacy channel branch and verify updates from a second session. Record the accepted latency tradeoff; do not claim event-backed realtime.

Update API documentation, runbook, Context Mesh links/status/outcomes, and the parity ledger in the same PR. Do not create separate docs-only review rounds.

## Mobile scope decision

PLA-1170/1174 explicitly keep mobile on legacy after the web cut, while ADR-102/runbook later require a PlayaOS-token mobile release first. Choose one consistent contract before implementation of dependent auth routing:

1. Recommended for this web task: retain legacy mobile on a separately configured legacy deployment/API host and keep its required services alive. The PlayaOS web deployment never queries the legacy database. Verify the shipped mobile app uses the retained host before flipping web.
2. Include the mobile migration: inspect wafflecamp-mobile, register its public OAuth/PKCE client and callbacks, migrate its API/data layer, and publish/dogfood a mobile release before the flip. This necessarily adds a third repository PR and release dependency.

Do not resolve this by accepting a legacy token against the PlayaOS identity store or by leaving the current single-host bearer handlers broken.

## Verification and review cost control

- Build packages first; run regression tests against old behavior to demonstrate failures.
- Run complete affected suites, repository Biome/type checks, root build and every affected Next/API build before opening either PR. Run runtime RLS tests when DB/schema paths change.
- Audit complete routes/client/OpenAPI parity, authorization, cross-account access, import reruns, all seven export tabs, realtime/polling behavior, storage checksums, and actual supported link destinations locally.
- Batch all source and Context Mesh fixes before one initial push per repo; open ready for review, never draft. Wait for all review bots, fix findings in a consolidated pass, and push one complete correction round.
- Use `gh` for PRs and checks. Merge PR 1 once required CI and review threads are green; publish/verify its client artifact; complete the already prepared PR 2 against that version. No placeholder production dependency or force/admin merge.
- Run the two import rehearsals and the documented dogfood checklist before the production flag change. Move provider ownership and schedules exactly once; do not double-send notifications/payments.
- Record the production flip and begin 72-hour Sentry monitoring. Do not claim the observation period complete early. Decommissioning remains outside this work until mobile and observation prerequisites are fulfilled.

## Context Mesh scope

PlayaOS: Public API and Embeds, Camp Logistics, Authentication, Reporting and Audit, Communications; decision indexes 042/043/044 and ADR-101/102/103; org-scoped query/auth patterns and missing-JWT-claim/personal-OAuth anti-patterns.

Waffles: Auth and Access, Bookkeeping Sheets Export, existing facade/sign-in/cutover decisions, server-action authorization patterns, and cutover runbook. Update existing feature ownership and links rather than duplicating documentation.

## Standing approval and selected decisions

User approved execution and routine decisions with “always approve”. Execute with visible-page polling every 15 seconds; retain mobile on separate legacy hosting; implement global self-service deletion with explicit cross-camp confirmation and sole-owner protections. Clean isolated branches exist in both repositories.
