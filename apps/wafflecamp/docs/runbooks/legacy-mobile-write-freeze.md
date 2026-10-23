# Legacy mobile write-freeze rehearsal

**Controls implemented and locally rehearsed; production activation remains pending.**
The [same-host decision](../../context/decisions/018-same-host-maintenance-cutover.md) keeps
Waffles web pages on the existing domain. The mobile maintenance gate does not prove every
installation has stopped writing.

## Existing controls

`src/proxy.ts` implements `MOBILE_MAINTENANCE_MODE=true`: member/admin API requests with an
Authorization header receive uncached 503 `MOBILE_MAINTENANCE` plus Retry-After before handler
execution. Cookie-based Waffles browser adapters remain available. This does not block direct
Supabase REST/RPC/storage calls, public APIs outside those prefixes, or provider/system writers.
No production flag activation is performed by this plan.

## Inventory before implementation

Inspect all released source versions and the live schema, grants, RLS, triggers and RPC definitions.
A conservative historical source scan found direct writes to `profiles`, `member_camp_years`,
`member_packing_items`, `member_custom_packing_items` and `shelters`. This is a starting list, not
an exhaustive enforcement boundary. Include RPCs, storage uploads/deletes, PowerSync/queued
writes, notification preference helpers, signup-triggered writes and service-client server actions.
Do not infer that API maintenance covers database clients.

Record ownership of each continuing provider/worker mutation. A service-role bypass must not
silently allow human requests through privileged server helpers during the source freeze.

## Implemented enforcement

Migrations `00302_add_legacy_write_freeze.sql` and
`00303_preserve_auth_sign_in_during_write_freeze.sql` add private operator-only controls in
`waffles_maintenance`. It starts with `enabled=false`, rewrites no application records and
leaves existing RLS/policies unchanged. Statement guards cover existing non-extension public
application tables, `storage.objects` and `storage.buckets`. Row guards cover signup, deletion
and sensitive identity fields on `auth.users` and `auth.identities`; separate statement guards
protect identity truncation. Operational token/sign-in timestamps and updates that leave identity
fields unchanged remain available. Public schema API types do not change.

The guard uses both the SQL connection role and JWT claims, preserving the client boundary
through security-definer RPCs, even ones changing claims. Client transactions take a shared
lock on the control row; activation waits for them, and stale repeatable-read writers fail
serialization rather than observing an old disabled value. Activation refuses incomplete or
disabled trigger coverage. A new public table needs its guard installed before enabling.

`LEGACY_WRITE_FREEZE=true` on a legacy Waffles deployment rejects human pages/actions and
APIs before privileged helpers execute. Mutating requests receive an uncached 503 JSON
`LEGACY_WRITE_FREEZE`, including server-action POSTs; page reads use the database-free
maintenance page. Image-like dynamic paths cannot escape the proxy matcher. Maintenance
resources, telemetry tunnel and explicit cron/queue/webhook paths retain their expected handling and existing
authentication. Once `PLAYAOS_BACKEND=playaos`, the legacy ingress flag no longer blocks
Waffles web workflows; keep `MOBILE_MAINTENANCE_MODE=true` for old bearer clients.

### Privileged jobs and Edge Functions

The same **default-off** `LEGACY_WRITE_FREEZE=true` switch pauses six Edge Functions before
client creation or any mutation: `delete-account`, `sync-burn-data`, `email-drain`,
`photo-export-drain`, `givebutter-queue-consumer` and `send-expo-notification`. They return
uncached 503 `LEGACY_WRITE_FREEZE` with Retry-After; existing preflight handling is preserved.
When unset/false, original handlers and authentication remain in effect. A paused consumer
must not read/dequeue messages, upload files, send email/push or alter retry counts.

The existing cron backend guard now returns the same retryable 503 for all twelve Vercel
cron routes while the backend is legacy and frozen. Authentication still runs first. Under
`playaos`, the existing successful skip behavior remains; this does not enable target jobs.

**Supabase Edge Function secrets and Vercel environment variables are separate.** Deploy all
six functions with the shared helper and verify their enabled secret independently from the
Waffles deployment variable. None is activated merely by merging this code. Account deletion
must reject before its FK cleanup: rejecting only the final Auth deletion permits partial loss.
Burn sync must reject direct admin requests as well as scheduler calls.

Pause business schedules and worker bindings, retain queue/event receipts, and drain in-flight
work before the final snapshot. Environment guards do not interrupt an invocation already
running. Restore only the assigned owner after reconciliation; never flush queues to make them
look empty. Apple signed revocation notifications remain separately owned security events.
Provider webhooks, credential-bearing tools and old deployments are not covered by these guards.

### Extra legacy deployments

A live management audit found three deployments absent from the active codebase. APNs
`send-push-notification` and `send-onesignal-notification` had already been retired in repository
history (PR318 and PR280). `transfer-signed-pdfs` was a one-off script containing a hard-coded
provider credential and person-specific mappings. Do not copy that source into git or invoke it
as a health check. No current repository/native caller or direct source database reference was
found; no requests appeared in the sampled 24-hour logs. That is not proof of safe deletion.

The three repository entrypoints are now **maintenance-only quarantine responders**, not
restored sender/transfer implementations. Except for preflight, they return uncached 503
`LEGACY_FUNCTION_PAUSED` with Retry-After without reading bodies or creating clients. They
remain paused when `LEGACY_WRITE_FREEZE` is unset: rollback of migration maintenance must not
revive retired behavior or replay one-off transfers.

Deploy these only from reviewed source, preserve each function's existing gateway JWT setting
(APNs false, OneSignal true, PDF transfer false), and retain previous live source privately for
operator rollback. Verify source after upload and use only rejection/preflight probes; never
send provider credentials or authorized mutation requests for a test. Keep the old PDF mappings
and credential out of git, screenshots and issue comments. Separately identify the credential's
owner/scope and arrange rotation if needed; this quarantine does not revoke it.

Quarantine leaves URLs present and reversible. It does not authorize deletion, provider account
shutdown, pending-work loss or final legacy project retirement. Inspect logs for unexpected
callers, assign disposition and retain the broader cutover acceptance gates.

Use Vercel's [custom skew threshold](https://vercel.com/docs/skew-protection#custom-skew-protection-threshold)
to exclude deployments older than the enabled maintenance deployment, then verify old deployment
query/header/cookie routes and direct/branch aliases separately. Do not delete the rollback
artifact or assume an anonymous 401 identifies the executing deployment. Record configuration,
last completed invocations and no-write receipts before accepting the source boundary.

Service-role database/REST/Storage writers and direct operator SQL remain available, so they
require assigned ownership and reconciliation. GoTrue identity writes (including admin Auth
API identity operations) are paused because its database connection does not distinguish
human from system identity changes; password sign-in, operational timestamp updates, token refresh and reads are independently tested.

Before activation, inspect reachable old deployments, deployment skew routing, edge functions
and all other privileged ingress. A read-only Vercel check on 2026-10-15 found
`skewProtectionMaxAge=14400` (four hours) on `waffles-admin`. Redeploying a new gate alone
therefore does not prove old requests use it. Drain/disable old-version routing and verify
older deployment URLs cannot accept human privileged writes. Do not accept the freeze while
any unowned service-role writer remains. Provider/system access is an explicit exception,
not proof of a fully stable source.

Do not add a spoofable minimum-version header as the security boundary. Older clients may not
send it, and their direct database operations bypass API version checks entirely.

## Isolated acceptance matrix

Use a fresh disposable local stack; never reset a shared stack. Prove actual behavior with real
JWT claims and database policies, not tests that merely search SQL text.

| Scenario | Required result |
|---|---|
| Maintenance disabled | Existing permitted writes work; existing role/tenant restrictions remain |
| Maintenance enabled | Member INSERT/UPDATE/DELETE/upsert and offline replay fail without data changes |
| RPC/security-definer write | Cannot bypass the freeze; include RPCs that write multiple tables |
| Anonymous/public submission | Cannot create imported legacy records during the freeze |
| Maintenance control mutation | Member/anonymous clients cannot change or disable it |
| Privileged human API/action | Blocked before a service client can mutate imported legacy data |
| Provider/system writer | Only assigned owner continues; its writes enter reconciliation evidence |
| Reads, auth refresh and website handoff | Behave according to the reviewed maintenance plan |
| Storage create/overwrite/delete | Explicitly blocked or separately paused, with object checksums preserved |
| Disable/rollback | Existing permissions restored without deleting sessions, files or pending edits |

Record before/after counts and checksums, denied-write receipts, remaining writer inventory,
activation/rollback commands, and the operator. The canonical migration and runtime tests are committed with the controls. Applying them to a
full-schema preview and completing the writer inventory remain prerequisites to production. Do not apply remote migrations from this
repository; follow its local/preview migration instructions.

## Local verification and scope

- Full application suite, TypeScript, Biome and production Next.js build pass.
- `supabase/tests/legacy_write_freeze_test.sql` verifies actual SQL/RLS behavior, control ACLs,
  anonymous/member writes, security-definer/forged-claim writes, preserved reads and rollback.
- `scripts/test-legacy-write-freeze.ts` uses real local Auth, REST and Storage services. It
  checks uploads/overwrites/deletes against actual bytes, identity writes, password sign-in, session refresh,
  explicit service writers, activation drain, stale snapshots and disabled identity coverage.
- A synthetic scale rehearsal applies the migration across 253 tables / 7,590 rows without
  changing row counts/checksums; this is not a clone of the legacy production schema.
- The local service probe requires a fresh loopback project named `waffles-write-freeze-*`,
  initially empty Auth/storage and the default-disabled migration. It refuses other projects.
  It creates/cleans synthetic fixtures and restores the switch to false in cleanup.

Use a **fresh disposable** Supabase project under a private temporary directory, select unused
ports, and apply migrations 00302 then 00303 transactionally there. Never reset a shared local stack or
point these commands at production. The fixture exercises real services and roles but does
not recreate the complete legacy schema, provider setup or production dataset.

```bash
# $freeze_test_root must identify your fresh waffles-write-freeze-* local project.
# Apply 00302 then 00303 with ON_ERROR_STOP and single transactions to its own database first.
supabase test db "$PWD/supabase/tests/legacy_write_freeze_test.sql" --workdir "$freeze_test_root"
pnpm exec tsx scripts/test-legacy-write-freeze.ts --workdir "$freeze_test_root"
supabase stop --workdir "$freeze_test_root" --no-backup
```

Regenerate public database types from the full-schema local/preview database when applying
migrations there; do not replace application types with the deliberately small service fixture.

## Activation and rollback (not executed in production)

1. Apply the reviewed migration through the local/preview workflow, verify default false and
   complete trigger coverage, and review full-schema behavior before scheduling production.
2. Set legacy ingress `LEGACY_WRITE_FREEZE=true` and mobile API maintenance in deployment
   configuration, redeploy, and verify uncached API/action rejection. Drain old deployment/skew
   routing and other human ingress; assign continuing privileged writers before proceeding.
3. An authorized database operator enables the database control transactionally:

```sql
BEGIN;
SET LOCAL lock_timeout = '10s';
SELECT waffles_maintenance.set_write_freeze(true);
COMMIT;
```

If the lock times out, activation failed: retry only after the earlier writers drain. Record
completion time, denied-write probes and the remaining privileged writer inventory before
capturing the final source snapshot. Apply no remote migration from this repository.

After import and acceptance, switch the existing Waffles deployment to PlayaOS with the legacy
database still frozen. Keep the original Waffles URLs; this procedure needs no DNS change.
Turning off an environment flag does not change the database switch.

Operational unfreeze, only after data and writer ownership are reconciled:

```sql
BEGIN;
SET LOCAL lock_timeout = '10s';
SELECT waffles_maintenance.set_write_freeze(false);
COMMIT;
```

Rollback does not delete or replay pending edits, change RLS, move domains or reverse the data
migration. Resume legacy ingress only when that is the reviewed backend rollback plan. Leave
the guards installed; structural removal, if ever needed, uses a separate forward migration.

## Release order

1. Publish and verify compatible maintenance OTAs; retain an honest installed-version coverage ledger.
2. Complete the isolated freeze implementation and rehearsal, OAuth/web acceptance and provider ownership.
3. At the agreed cutover window, activate reviewed ingress/write controls and establish a stable source.
4. Import/reconcile final data and storage, deploy the PlayaOS-backed Waffles frontend on the existing
   production project, and verify `/admin` and `/member` workflows there.
5. After the replacement is available in the App Store, publish compatible update-required gates.
   Keep website access and stored offline edits; do not silently replay those edits into the new backend.
6. Observe the documented 72-hour window and remaining dependencies before considering retirement.

This plan neither releases the App Store binary nor changes DNS, production configuration,
provider subscriptions or member data.
