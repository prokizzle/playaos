# Waffles final web cutover evidence

Code readiness is separate from production acceptance. This runbook performs no production writes,
Google reconnects, job arming, sends, or retirement automatically. Retain legacy mobile on its own
host and services; decommissioning is outside this cutover. ADR-101/103 govern the dispositions.

## Collect a reproducible inventory

Run `python3 scripts/waffles-cutover-inventory.py --legacy-repo /path/to/waffles-admin`
and save its JSON outside git. Exit 1 means evidence is pending, including when source files are
missing. The report fingerprints all seven actual legacy edge functions, their current PlayaOS
implementations and legacy SQL files referencing their schedules. It is a source inventory, not
proof that deployed schedules match source. Run `scripts/waffles-cutover-readiness.sql` through
psql with a verified `org_id` and an operator read-only database connection; keep the dated output
in restricted evidence storage. It inventories real integration/token metadata, all cron schedules,
job outcomes and Vault-secret presence, without dumping secrets. Inventory legacy `cron.job`
using `SELECT jobid, jobname, schedule, active FROM cron.job ORDER BY jobname` and export manually
configured Supabase Queue Workers, Vercel cron and external schedules separately. Never include
raw cron command text, tokens, email bodies or credential values in the public report.

| Legacy edge function | PlayaOS equivalent | Ownership and retained mobile prerequisite |
| --- | --- | --- |
| email-drain | `process-queue`, email consumer | One sender per event/account dataset; retain legacy drain for legacy mobile-originated work. Inspect queue backlog before any transfer. |
| givebutter-queue-consumer | `process-queue`, Givebutter replay/refund/orphan consumers | Verify webhook destination, per-org Vault key, queue producer and drain ownership; never replay the same provider event in both systems. Legacy worker may be manually scheduled. |
| photo-export-drain | `process-queue`, photo_export consumer (ADR-098) | Verify downloaded ZIP and scoped storage paths; retain legacy export worker while legacy clients request legacy jobs. |
| sync-burn-data | bm_sync consumer and enqueue-bm-sync (ADR-094) | Preserve legacy PowerSync/mobile occurrences and source sync; validate source six-hour cron independently. |
| send-expo-notification | push consumer (ADR-093) | Verify device registration and destination project for shipped mobile. Retain legacy Expo path until installed clients migrate. |
| apple-auth-webhook | `supabase/functions/apple-auth-webhook` | Verify Apple Services ID/audience and actual developer-console endpoint; legacy Apple identities still need their legacy revocation handler. |
| delete-account | global auth-owned self-service deletion | Verify portal account link and `auth.playaos.app/account/delete` cross-camp confirmation and sole-owner refusal. Retain legacy mobile deletion against its legacy identity store. Never direct a legacy token to global PlayaOS cleanup. |

The separately ported Node jobs live in `services/api/src/jobs/registry.ts`: email-retry,
givebutter-reconciliation, givebutter-webhook-activities, givebutter-catalog-sync,
givebutter-tier-drift-check, member-reminders, kitchen-briefing and google-token-health.
These are not replacements for every edge function. Inventory each actual schedule before arming;
source comments saying “unarmed” do not prove production state.

## Immediate Waffles integration scope (owner decision, 2026-10-17)

The configurable SES/Resend receiving and forwarding path is described in
[Email adapters](email-adapters.md). It is an opt-in replacement for the legacy Resend-specific
path described below, and requires its own provider configuration, worker schedule and controlled
delivery acceptance. Do not treat deploying an adapter as activating receiving.

Google was never live on wafflecamp.com. Its verification demo and first launch are
future work, not cutover parity requirements. Keep Google jobs unarmed pending
approval and acceptance. SheetDB is deferred until spring; do not configure or
clear a production sheet for this cutover. The Google/seven-tab checklist below
applies when those integrations launch. Crowded is unused and needs no migration.

Use the existing dedicated wafflecamp.com Amazon SES setup for outbound mail;
retain playaos.app's own setup for platform mail. Per-camp SES integration Vault
JSON accepts `fromAddress`, `region`, optional `fromName` and optional `credentials`
with `accessKeyId`, `secretAccessKey`, optional `sessionToken` (ADR-115). Select
`provider=ses`, `category=transactional`, `scope=org` and the verified camp org.
Never copy credentials into public metadata or queue payloads. Use privileged
configuration writes; validate AWS identity, permissions, region and delivery
before activation. Configured SES sends use the direct/retry path, so runtime AWS
credentials need not be replaced globally. Before activation verify the Node retry
route, no-send ping/ledger and email-retry schedule: a recorded retry is not proof
of processing. This does not configure SES event
tracking or replace inbound applicant reply receiving (PLA-1431). Its existing
keyed forwarding path still requires Resend and remains separately gated; this
change does not claim an SES-only reply-forwarding migration.

Givebutter credentials live in `givebutter_integrations`, separately from
`org_integrations`. Inspect API-key/signing-secret presence without printing
values. Extract public account/widget identifiers from source and compare actual
active year/tier rows; do not replace them with a single fallback widget. Read-only
2026-10-17 audit found the account and all seven active 2026 mappings already match.
Do not reconnect blindly: the connect helper provisions a remote webhook. Verify
provider validity/delivery ownership separately before changing destinations.

## Google and seven-tab export rehearsal

Do not import legacy Google tokens. Every interviewer with usable booking slots reconnects through
the portal Google settings. Compare the actual interviewer/slot roster with `admin_google_tokens`
metadata and rehearse a booking/calendar write per interviewer. A super admin separately connects
the camp calendar (`org_google_connections`) and verifies `/admin/calendar` can list and refresh
using that connection; `google-token-health` does not monitor it.

Only after reconnect, per-org email ownership, Vault `api_base_url`/`scheduled_jobs_key`, deployed
Node route, and the no-send ping/ledger probe are verified should the operator arm the existing
`cron_google_token_health()` invoker through the ADR-089 schedule workflow. Record schedule,
operator, time, first successful `scheduled_job_runs` result and refresh/warning rehearsal.
Token-health can send warnings: do not run it as a read-only probe or add a duplicate scheduler.

Configure the Waffles org through the existing reviewed `saveSheetdbConfig(orgId, {apiId})`
operator helper. Use a secret manager/server-only execution environment; never place an API id in
source, shell command arguments, public artifacts or metadata. Verify the row is `sheetdb`,
`google_sheets`, `org`, active and references a valid Vault secret. No env-var fallback exists.
Prepare a dedicated rehearsal spreadsheet with exact tabs and headers from
`packages/portal-data/src/sheetdb/unified-export.ts`: Members, Shift signups, Shelters, Power,
Headcount, Dietary, Menu. Sync clears and rewrites tabs: explicitly select the rehearsal target.

Portal `/admin/export` and `POST /api/v1/admin/bookkeeping/sheets/sync` invoke the same seven-tab
service. API requests need a camp key with `members:write` plus a verified active admin member JWT.
Capture `{year,tabs:[{name,rows}]}`, compare all seven counts and representative cell values with
the imported active-year database, and download the resulting spreadsheet. Test a missing/headerless
tab in the rehearsal sheet: the failure must list completed and failed tabs with repair instructions.
Re-run after repair. CSV export and two successful tabs do not satisfy this gate.

## Evidence gates and flip

API/SDK deployment can precede the deletion migration only through the uncached,
history-verified pre-feature auth path documented in ADR-104. Deletion cannot start
until its claim table and database guards commit. A recorded migration with a missing
table, or an unverifiable history lookup, fails closed. Migration application and
actual deletion acceptance remain required before the backend switch.
After personal cleanup commits, the durable marker enters `auth_pending`. The Auth-user
delete trigger records completion in that same deletion transaction, including a lost
HTTP response or a later commit after the caller exits. A live Auth account can still
retry; an ambiguous result checks the durable completion record.

Apply `20261009052349_atomic_queue_dlq_handoff.sql` before deploying the new
`process-queue` consumer. Its service-only RPC performs replay release, DLQ insertion,
and source removal in one transaction. Until the RPC exists, retain the current worker;
an active dispatch lease must prevent a handoff without creating another DLQ entry.

The document bucket must be private and support the API's 100 MiB document limit.
Apply `20261009000610_ensure_documents_storage_bucket.sql` and ensure the project's
global Storage file-size limit is at least 100 MiB. A bucket-level setting cannot
override a lower global limit; verify the Storage API accepts the configured limit.
Keep document access on the authorized server's signed URLs, without a broad browser policy.

Collect two independently identified source snapshots and rehearsal results: source/target counts
and checksums, durable auth/id-map reconciliation, skipped packing placements and approved losses,
storage checksum/download reports, member-bound read/write smoke tests and second-session polling.
Record verified OAuth client/callback/scopes and the installed mobile binary's retained API host.
Record sender/domain, Resend audiences, Givebutter webhook/campaign, Stripe and Apple ownership
with a single responsible system for each event. Keep pending Google Contacts approval automation
explicitly deferred; manual `/admin/contacts-sync` remains available.

Prepare and review the member notice covering sign-in, Google reconnect, packing metadata losses,
portal destinations, account deletion scope, polling latency and retained mobile behavior. This
runbook does not send it. A delivery receipt from the authorized sender is the notice evidence.

Supply `--evidence /restricted/evidence.json` to the inventory script. Keys are the reported gate
names; each value needs `status: "verified"`, `operator`, `verifiedAt`, an existing local `artifact`
and its exact SHA-256. Artifact contents must be reviewed against the checks above; a hash alone
does not validate a provider operation. Without evidence every gate remains pending. Exit 0 means
all artifacts are present and attested, not independent proof that production is safe.

After all gates are reviewed, the authorized controller records flag flip time and rollback owner,
then watches Sentry/auth/booking/payment/export/queue outcomes for a real 72 hours. Record start,
end and findings; never label an unelapsed window complete. Retain legacy project, source objects,
snapshots and mobile workers throughout. No automatic decommission follows a green report.

## Recover an interrupted storage copy

The private checkpoint remains resumable after a worker is killed. Its `.lock` file
is a fail-closed mutex: recovery is an operator action, without a timeout that could
let another worker start while an upload is still running.

Stop every copy worker using that checkpoint. On the original worker host, inspect
open handles to the lock and confirm the original process has exited:

```bash
CUTOVER_CHECKPOINT=/absolute/path/to/the/reviewed/manifest.json
lsof -- "$CUTOVER_CHECKPOINT.lock"
```

Once no worker holds the lock, remove only the stale mutex:

```bash
rm -- "$CUTOVER_CHECKPOINT.lock"
```

Retain the checkpoint and rerun the same reviewed source session, field inventory,
and durable id maps with that checkpoint path. The adapter checks checkpoint identity,
verifies destination checksums, and resumes the remaining copies and field rewrites.
Serialize recovery on the original worker host; a worker on another host needs its
own reviewed checkpoint rather than sharing this local mutex.

## Custom-audience broadcast deployment (PLA-1376)

The durable preparation path requires its migration, API job, paired dispatch credentials and Edge consumer before custom-audience sends are enabled. Follow the [deployment and recovery runbook](broadcast-preparation.md). Code verification does not replace a consented non-production queue-drain receipt, and configuring broadcasts must not arm unrelated scheduled jobs.

## Applicant reply delivery (PLA-1431)

Inbound replies default off: `RESEND_APPLICATION_REPLIES_ENABLED` must remain unset or false until
the worker/configuration and provider event ownership are verified. The portal rejects signed
receiving events with uncached 503 before database/queue work while disabled; this is not proof of
durable provider buffering. Enable the flag through the authorized portal deployment only after
those gates and the acceptance plan are established.

Do not treat Resend delivery-status webhook acceptance as inbound-reply parity. Before moving
`email.received`, verify the target `process-queue` worker includes keyed forwarding support
(`email-idempotency.ts`), with the same Resend account ownership as the portal Receiving API.
Configure the same `RESEND_APPLICATION_REPLIES_API_KEY` in the portal and worker after verifying its receiving-account access and the queued From address is verified there. This reply-only key does not select Resend for ordinary queued mail; do not introduce a global worker `RESEND_API_KEY` just to enable replies, because that overrides its normal SES selection. Existing global keys remain a compatibility fallback. An explicitly blank dedicated key fails closed.
Confirm portal `RESEND_WEBHOOK_SECRET`, `RESEND_INBOUND_DOMAIN` and
`NEXT_PUBLIC_BASE_DOMAIN` configuration without exposing their values. The receiving endpoint
is the camp portal's `/api/webhooks/resend`; the existing Waffles public URLs stay unchanged.

Rehearse one authorized test-account manual interview reply: content appears only in its camp
conversation; assigned interviewer receives the forward and Reply targets the applicant mailbox (not the inbound
application route); direct interviewer replies are not automatically captured in the conversation; replaying the same receiving email ID
does not create another message or queue entry. Check worker completion, bounded retries/DLQ
and old in-flight provider events separately. Preserve imported `resend_id` values. Do not renew
a forwarding deadline/key for DLQ replay before reconciling the provider outcome. No real applicant
sends or subscription changes are implied by this checklist. See [ADR-113](../decisions/113-inbound-application-replies.md).
