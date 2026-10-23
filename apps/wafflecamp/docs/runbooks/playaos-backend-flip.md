# PlayaOS backend flip runbook

This is a release checklist for `PLAYAOS_BACKEND=legacy` → `playaos`
(PLA-1172; ADR-086/095/102/103). Code and local tests do not establish that
production prerequisites below are complete. This work does not authorize a
production flag change, destructive cleanup, or a mobile release.

## Release and evidence gates

1. Ship one ready-for-review PR per repository: PlayaOS API/auth/SDK changes
   and Waffles adapters, tests and documentation. Complete the required checks,
   builds and review before merging. Waffles depends on the API contracts in
   the `@playaos/api-client` 0.56 release. Merge and deploy PlayaOS, publish and
   verify that SDK release, then update Waffles to the published dependency and
   verify a clean install/build. A local workspace package link is development
   evidence, not a production dependency or proof of npm publication.
2. Record two successful import rehearsals with source snapshots, row counts,
   reconciliation reports and exceptions. Download storage objects, verify
   checksums and target downloads, and retain manifests for photos, documents
   and signatures. Identify source members whose auth provisioning failed and
   conflict-ignored owner/admin profiles before sign-in testing.
3. Verify browser OAuth on a fixed staging host: exact callback registration,
   org-bound confidential client, sealed session cookie, refresh past token
   expiry, logout, revoked token and non-admin denial. Verify production values
   independently; do not infer them from local environment files.
4. Keep the existing Waffles production domains and `/admin`/`/member` frontend. DNS access is
   unavailable; moving `app.wafflecamp.com` or redirecting all pages into the PlayaOS portal is
   not the production plan. The independent candidate remains staging. Inventory shipped
   mobile API hosts and compatible runtimes, publish maintenance bridges and record adoption
   limits. See [same-host cutover](../../context/decisions/018-same-host-maintenance-cutover.md).
5. Rehearse the [legacy write freeze](./legacy-mobile-write-freeze.md). API maintenance and OTA
   gates do not cover every direct database write. Establish a stable source before the final
   import and assign explicit ownership to every continuing provider/system writer. Keep
   stored edits intact; do not claim all devices updated from publication evidence alone.
6. Verify the seven-tab SheetDB export trigger, seeded Waffles integration and
   an actual export. CSV downloads or the reduced two-tab export are not parity.
   Verify Google connections for all interviewers and the camp calendar; arm
   and test token-health monitoring separately from the camp connection.

## Feature dispositions on the PlayaOS web deployment

| Surface | Behavior and validation |
|---|---|
| Members, applications, payments, shifts, shelters, documents, bikes, photos, summer camp and notifications | Supported Waffles pages/actions use member-bound PlayaOS facade/API contracts. Verify real reads and writes in staging, including role and foreign-member denial. |
| Packing organizer | Functional Waffles adapter: account-global bins remain visible across years, including empty bins; assignments belong to the selected year. Verify create/rename/delete/assign/remove and imported placements. Import reports must identify skipped placements and dropped legacy transport metadata. |
| Realtime-dependent views | Approved replacement: visible-only polling every **15 seconds**, using actual domain reads or React Query/router refresh. Stop timers on hide/unmount; refresh on return, focus and reconnect. Successful local writes preserve immediate refresh/invalidation. Verify changed domain data, not heartbeat or placeholder events. |
| Calendar, contacts/sync and integrations | Link to the corresponding org-scoped PlayaOS portal pages; Waffles legacy actions refuse. Reconnect provider accounts in PlayaOS and verify operations there. |
| Account settings/deletion | Waffles account/deletion links lead to `https://{slug}.playaos.app/member/settings/account`, whose authenticated deletion link leads to `https://auth.playaos.app/account/delete`. Verify the auth-owned global deletion surface independently. |
| Rideshare, gates, Waffles MCP/OAuth consent and unsupported phone verification | Explicitly hidden/refused on the PlayaOS web deployment; legacy deployment behavior remains available where applicable. No placeholder replacement. |
| Supported bearer API routes and browser admin adapters | Verify member-bound tokens and original response contracts. Known browser adapters may use verified sealed cookies when Authorization is absent; invalid explicit bearer never falls back. Cookie mutations enforce same-origin Origin. |
| Unsupported mobile-only API contracts on the PlayaOS web host | Authenticate first, then return 410 with `LEGACY_MOBILE_HOST_REQUIRED`. This is web-host isolation, not a mobile migration. Mobile maintenance is the selected cutover strategy; the separate legacy deployment is not an accepted guarantee of continued installed-client operation. |
| Webhooks, unsubscribe links, queues and workers | Validate each supported PlayaOS replacement and the exact provider URL/signature configuration. Keep legacy dependencies required by mobile; isolate or retire only dependencies with recorded evidence and ownership. |

The legacy database guard must have an empty `PENDING_DISPOSITION` list and
passing behavior tests. Structural gating alone is insufficient: supported
paths must perform their actual domain operations without invoking legacy
factories. Verify webhooks and unsubscribe behavior against their current
handlers; earlier blanket claims that all webhooks return 410 are obsolete.

Global account deletion is explicit across camp memberships. Verify sole-owner
and sole-admin guards, personal storage/container cleanup, auth identity removal,
shared-session revocation, and anonymized **retained operational history**.
Partial cleanup retains durable retry state; the authenticated auth-owned page
must remain reachable after portal membership removal. If auth identity deletion
already succeeded but finalization failed, follow the support recovery message;
do not create another account to retry. Test both failure/retry and success,
including rejection of another account's identity.

## Sign-in configuration

Browser sign-in uses `/auth/playaos/start` → PlayaOS authorization →
`/auth/playaos/callback`, then a sealed `playaos_session` cookie; the PlayaOS
branch does not read a legacy Supabase session. Confirm these values on the
actual deployment, without recording secrets in this runbook:

| Variable | Required configuration |
|---|---|
| `NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL` | `https://auth.playaos.app` |
| `NEXT_PUBLIC_PLAYAOS_CONFIDENTIAL_CLIENT_ID` | Registered non-revoked confidential client in the Waffles org |
| `PLAYAOS_CLIENT_SECRET` | Matching server-only client secret |
| `PLAYAOS_OAUTH_REDIRECT_URI` | Actual web host callback, registered byte-for-byte |
| `PLAYAOS_SESSION_SECRET` | Strong server-only sealing secret; rotation signs users out |
| `NEXT_PUBLIC_PLAYAOS_ORG_SLUG` | Correct org slug; build-time inlined for portal links |

Register each fixed host explicitly; arbitrary preview URLs are not covered.
Confirm refresh-token reuse settings, expiry, token claims/auth hook and enabled
social providers. Tokens carrying `client_id` must resolve to the permitted
org/client. Rehearse sign-in and authorization before sending the member notice
about PlayaOS sign-in and credentials; do not claim notification delivery merely
because the notice text exists.

## Execute the web cutover

After all gates have recorded evidence and the production change is approved:

1. Establish the reviewed source write freeze, including direct legacy mobile writes,
   before capturing the final source snapshot and storage manifests. Apply and reconcile
   the final delta; explicitly account for any approved continuing system writes. Validate recent payments,
   applications, documents, bins and empty bins against the rehearsal reports.
2. Route providers to verified PlayaOS endpoints for the migrated web workflows.
   Check signatures and delivery/retry logs. Shared mobile dependencies require
   a separate routing/ownership decision before changing them.
3. Stop, drain or retire only the legacy workers/queues proven exclusive to the
   migrated workflows. Record queue depths and disposition of pending messages.
   Do not blanket-purge pgmq/SQS, remove SES subscriptions, disable edge functions
   or unschedule jobs that retained mobile still uses.
4. Set `PLAYAOS_BACKEND=playaos` on the **web** deployment and redeploy. Do not set
   production `PLAYAOS_BACKEND__<DOMAIN>` overrides. Keep the reviewed mobile API and legacy
   database write controls active; no DNS or domain reassignment is required.
5. Run production smoke checks with member and admin accounts: sign-in/refresh,
   real supported mutations and resulting data, polling refresh, downloads,
   booking ICS, export, notification delivery and provider webhooks. Confirm
   explicit invalid bearer rejection, cross-origin cookie mutation rejection,
   mobile maintenance responses, direct legacy write denial, and the Waffles web workflows
   at their existing URLs.

Watch errors, provider retries, queue ownership and web-versus-mobile traffic for
72 hours. Record findings and reconciliation; elapsed time alone does not prove
zero legacy dependencies. This document does not certify a production flip.

## Rollback and eventual decommission

A flag rollback changes web routing; it does not copy PlayaOS writes back to
legacy. Before rollback, record the affected interval and reconcile data and
provider/worker ownership. Redeploy the web host with `PLAYAOS_BACKEND=legacy`
only under the approved rollback procedure; keep mobile maintenance and write-freeze
ownership explicit instead of automatically resuming queued legacy edits. Avoid blind bulk
imports that overwrite newer PlayaOS data.

Legacy decommission is a later, separate decision (PLA-1385). First prove that
all shipped clients and external dependencies have moved or retired, reconcile
remaining writes, and take verified restorable database and storage backups
outside the project. Only then consider a pause and monitored quiet period.
Deleting the legacy Supabase project is irreversible and requires explicit owner
approval; neither this cutover nor a passing guard authorizes it.

## Independent candidate preparation (staging only)

The existing `waffles-playaos-web` project in `feeling-mindful` remains a fixed staging host.
Do not move `app.wafflecamp.com` to it as part of this plan. After acceptance, deploy the
PlayaOS-backed Waffles frontend through the existing production `waffles-admin` project and
domains. Register the actual production OAuth callback byte-for-byte before switching the
backend; the staging callback remains distinct.

Keep automatic candidate production builds and inherited legacy cron schedules disabled unless
that project has a separately reviewed purpose and provider/job ownership. Do not enable a
second scheduler merely to make deployments automatic. The original
[host decision](../../context/decisions/014-independent-playaos-web-host.md) records preparation;
the [same-host decision](../../context/decisions/018-same-host-maintenance-cutover.md) supersedes
its production domain assignment.

## Off-season maintenance bridge

Publish the JS maintenance gate from each verified installed runtime checkout with
`EXPO_PUBLIC_MOBILE_MAINTENANCE_MODE=true`. Verify runtime fingerprints before publishing,
then verify receipt and blocked replay on an installed client. Stored pending edits remain intact.
A reviewed compatible OTA or replacement binary ends maintenance. Some historical bridges
have a maintenance-only root, so disabling the environment flag alone does not restore their
normal routes. Do not re-sign into another account or clear storage as an update procedure.
Publish store-update wording only after the replacement is actually released and available.

The server flag `MOBILE_MAINTENANCE_MODE=true` returns uncached 503 responses with
`MOBILE_MAINTENANCE` and `Retry-After` on `/api/member` and `/api/admin` requests carrying Authorization. These routes retain
their original bearer authentication when the flag is off. This does not stop old clients
that write directly to Supabase, or public booking APIs, cron jobs, and provider webhooks.
Inventory those independently before flipping the shared host.

The PlayaOS-mode Waffles admin dashboard now stays on the Waffles host and reads the existing
canonical report rollup. Its prior dashboard-only portal link-out is superseded; other approved
link-outs remain. The legacy dashboard is unchanged.
