# SES delivery-event ingestion design

**Date:** 2026-07-02
**Issue:** [PLA-798](https://linear.app/feelingmindful/issue/PLA-798) — repurposed from "SES email migration with SQS queue integration"
**Status:** Approved — ready for implementation plan.
**Related:** PLA-799 (Pinpoint / delivery analytics — builds on this), PLA-739 (email retry + observability), ADR-045 (`@playa-os/queue`).

> Reviewed by 5 adversarial verification agents (2026-07-02). All codebase/AWS
> factual claims confirmed; the 5 design gaps they found (transient-bounce
> terminality, Resend-path logging, send/log atomicity, consumer throughput,
> esm.sh test isolation) are incorporated below.

## Problem

PLA-798 was written **before** the pgmq email queue existed. Its original goal —
rate-limit + retry for SES sends — is now fully delivered by pgmq
(`playaos_email_queue` + visibility-timeout retry + `playaos_email_dlq`, consumed by
`supabase/functions/process-queue/consumers/email.ts`). An outbound
`pgmq → SQS → SES` buffer would be a **second queue in series doing pgmq's job**:
redundant, plus net-new AWS infra, a new dependency, and an email path that diverges
from the other 8 pgmq consumers. It was dropped.

The one thing SQS provides that pgmq **structurally cannot** is receiving SES's
**delivery / bounce / complaint** events (they originate in AWS, not Postgres). That
event feed is the foundation of the project's north-star "delivery dashboard" and the
analytics in PLA-799. PLA-798 is repurposed to build it.

Two concrete gaps this closes:

1. **Queued emails are never logged.** `packages/portal-data/src/email/client.ts`
   returns at the enqueue branch (lines 60–83) **before** the `email_logs` insert
   (line 126). Every queued email today has **no `email_logs` row** — so there is
   nothing to attach a delivery status to. This design writes the row in the
   consumer for **both** send paths (SES and the Resend override).
2. **No delivery outcome is captured.** `email_logs` has `opened_at` / `clicked_at`
   columns that nothing populates, and no `status` / bounce columns at all. The
   PLA-739 `observability.ts` counters (delivered / bounced / complained per domain)
   have no event source feeding them.

## Current state (what already exists — do not rebuild)

| Piece | Location | Notes |
|---|---|---|
| pgmq email queue + DLQ + retry | `process-queue/index.ts`, migration `20260326000000_create_pgmq_queues.sql` | batch read (qty 10, vt 30s), **one batch per invocation** (no drain loop), DLQ after 3 reads |
| SES v2 direct send | `process-queue/consumers/email.ts` | `aws4fetch`, `AWS_*_SES` creds, single recipient (`ToAddresses:[to]`), **Resend override when `RESEND_API_KEY` set** |
| Email send facade | `packages/portal-data/src/email/client.ts` | enqueues (`@playa-os/queue`) or direct-sends |
| `email_logs` table | schema `2514` | `id, email_type, broadcast_id, subject, sent_at (defaultNow), opened_at, clicked_at, user_id, org_id` — **no recipient, no status, no ses id** |
| `suppressed_addresses` table | schema `2649` | `address, reason (default 'hard_bounce'), suppressed_at, source_email_id → email_logs.id, org_id`; UNIQUE `(address, org_id)` |
| Retry / observability / failure-classification / suppression modules | `packages/portal-data/src/email/*` | PLA-739; Node — **not importable from Deno edge** |
| pg_cron edge invocation | `20260326000000_create_pgmq_queues.sql:159-181` | `cron.unschedule(...) WHERE EXISTS` guard + `cron.schedule` → `net.http_post(/functions/v1/process-queue, Bearer service_role)` |

No SQS anywhere. No SES configuration set / event destination in app code. No IaC
(no Terraform) — AWS resources are provisioned manually; LocalStack (`scripts/setup-local.sh`)
covers dev. There is **no shared edge-fn Supabase-client helper**: each function inlines
`createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)` from `esm.sh` (e.g. `index.ts:1,79`).

## Goals / Non-goals

**Goals**
- Capture the SES `MessageId` on send and write an `email_logs` row for **every** queued
  send (SES and Resend-override paths).
- Ingest SES Delivery / Bounce / Complaint / Reject events and reflect them on `email_logs`.
- Suppress **permanent** bounces + complaints via the existing `suppressed_addresses`.

**Non-goals (→ PLA-799)**
- Delivery analytics / dashboard UI; Amazon Pinpoint.
- Open / Click engagement tracking (needs config-set engagement + a privacy decision).
- Storing recipient address on `email_logs` (suppression keys off the event's recipient
  + the log row's `org_id`; a recipient column can be added by PLA-799 if needed).

## Architecture

```
send path (existing pgmq, + capture/log):
  app ──enqueue──▶ playaos_email_queue ──cron──▶ process-queue/consumers/email.ts
                                                   │ SES v2 SendEmail (ConfigurationSetName) → MessageId
                                                   │   (or Resend override → no MessageId, no SES events)
                                                   └─▶ INSERT email_logs {…, ses_message_id?, status:'sent'}
                                                        (after successful send; log-write errors swallowed)

event path (new):
  SES ──event──▶ SES configuration set ──▶ SNS topic ──(raw delivery)──▶ SQS queue ──┐
                                                                                       │ redrive→ SQS DLQ
  cron ──▶ /functions/v1/process-ses-events ──drain: ReceiveMessage×N──▶ parse SES ────┘
             │ lookup email_logs by ses_message_id
             │ UPDATE status/*_at (+ bounce_type), precedence-guarded
             │ permanent bounce | complaint → upsert suppressed_addresses
             └─ DeleteMessage on success
```

## Schema changes — `email_logs`

New migration (`supabase migration new email_logs_delivery_status`), then `pnpm db:pull`
+ post-pull fixes. **Note:** the live Drizzle schema is `packages/db/src/schema/schema.ts`
(per `drizzle.config.ts`), not the root path the `db-regen` skill still names; these are
plain `text`/`timestamptz` additive columns, so **none** of the citext/tsvector/default-escape
post-pull fixes apply here.

```sql
ALTER TABLE public.email_logs
  ADD COLUMN ses_message_id text,
  ADD COLUMN status         text NOT NULL DEFAULT 'sent',
  ADD COLUMN delivered_at   timestamptz,
  ADD COLUMN bounced_at     timestamptz,
  ADD COLUMN complained_at  timestamptz,
  ADD COLUMN bounce_type    text;   -- 'Permanent' | 'Transient' | 'Undetermined' (SES)

CREATE INDEX idx_email_logs_ses_message_id ON public.email_logs (ses_message_id);

-- status domain (app-enforced text, matching circuit_breaker_state.state style):
--   'sent' | 'delivered' | 'deferred' | 'bounced' | 'complained' | 'rejected'
--   'deferred' = a Transient/Undetermined bounce (NON-terminal; a later Delivery overrides)
--   'bounced'  = a Permanent bounce (terminal)
```

RLS: `email_logs` already has an org-scoped **SELECT** policy; there is no INSERT/UPDATE
policy, and the service-role edge functions bypass RLS, so no new policy is required.

## Send-side change — `process-queue/consumers/email.ts`

`processEmailMessage` currently returns `void` and never touches the DB. Change it to
accept the service-role Supabase client (created inline in `index.ts`, mirroring the
existing pattern) and:

1. **SES path:** when `SES_CONFIGURATION_SET` is set, add `ConfigurationSetName: <env>`
   (a valid top-level SES v2 request field) to the body so SES emits events. Read the
   response JSON and extract **`MessageId`** — this is the SES v2 SendEmail response's
   `{"MessageId":"..."}` (the value SES also echoes as `mail.messageId` in events; **not**
   the rewritten `Message-ID` email header). Return it.
2. **Resend path:** unchanged send; no config set, no `MessageId`, no SES events.
3. **Log after send (both paths):** insert an `email_logs` row from the queue payload
   (`org_id`; `user_id = memberId`; `email_type`; `subject`; `broadcast_id`) plus
   `status='sent'` and `ses_message_id` (the SES MessageId, or `null` on the Resend path).
   `sent_at` defaults in the DB. **Wrap the insert in try/catch that logs and swallows** —
   the send already succeeded, so a log-write failure must **not** rethrow (which would
   trigger pgmq redelivery and a duplicate send). A rare missed row simply means that
   message's later SES events find no match and DLQ — observable, not corrupting.

`memberId` and `broadcastId` are **optional** on `EmailQueuePayload`, so `user_id` /
`broadcast_id` may be null (member-less/transactional sends) — consistent with those
columns being nullable. No producer change is needed (`EmailQueuePayload` already carries
all five fields).

**Send/log atomicity.** Ordering is send → log → pgmq-delete. Because the log write is
swallowed, this change introduces **no new duplicate-send window** beyond the pipeline's
pre-existing at-least-once semantics (a crash between a successful SES send and the pgmq
delete already re-sends today, for all 9 consumers). We deliberately do **not** pre-insert
a `sending` row keyed by `msg_id` — the added schema + `index.ts` plumbing isn't justified
for a window that already exists pipeline-wide.

## Event-ingestion consumer — new edge fn `supabase/functions/process-ses-events/`

Mirrors the `process-queue` shape (auth guard, structured logs) but reads **AWS SQS**.

- **File layout (test-critical):** `index.ts` owns everything that imports `esm.sh` URLs —
  the inline `createClient` Supabase client **and** the `aws4fetch` SQS calls — because
  vitest/node cannot resolve `https://` imports (only `esm.sh`-free files are unit-tested,
  matching `email.ts`). All **pure logic** goes in sibling modules with **no `esm.sh`
  imports**: `parse.ts` (SES-event + SNS-envelope parsing) and `map.ts` (`eventType` → status
  + precedence guard + suppression recipients). Tests import only these. Suppression itself
  (the `suppressed_addresses` upsert) is performed **inside the `apply_ses_event` RPC**,
  transactional with the status update — not a separate module.
- **Auth:** same guard as `process-queue` — require `Authorization: Bearer <service_role>`.
- **SQS receive (AWS JSON protocol):** `aws4fetch`-signed POST to
  `https://sqs.<region>.amazonaws.com/` with `X-Amz-Target: AmazonSQS.ReceiveMessage`
  (signed) and `Content-Type: application/x-amz-json-1.0` (set on the request; aws4fetch
  leaves Content-Type unsigned, which is fine), body
  `{"QueueUrl","MaxNumberOfMessages":10,"WaitTimeSeconds":0}`. Creds from
  `AWS_ACCESS_KEY_ID_SES` / `AWS_SECRET_ACCESS_KEY_SES` (region `AWS_REGION`), queue URL
  from `SES_EVENTS_SQS_URL`. Ack via `AmazonSQS.DeleteMessage`.
- **Drain loop (throughput):** a broadcast of *N* recipients produces ≥2·*N* events
  (Send + Delivery, more on bounce). A single 10-message receive per cron tick cannot keep
  up. Loop `ReceiveMessage` (10 at a time) **until the queue returns empty or a
  per-invocation budget is hit** (cap: ~time budget < the edge-fn wall clock, e.g. stop
  after ~50s or M batches). Unprocessed backlog stays on SQS for the next tick.
- **Parse:** with SNS→SQS **raw message delivery** enabled, the SQS body is the SES event
  JSON directly. Defensive fallback: if the body is an SNS envelope
  (`{"Type":"Notification","Message":"…"}`), `JSON.parse` the inner `Message`.
- **Ack semantics:** `DeleteMessage` on success; on failure leave the message (visibility
  timeout re-delivers; redrive → DLQ after `maxReceiveCount`).
- **Gate:** if `SES_EVENTS_SQS_URL` is unset, return `{processed:0}` (no-op until infra exists).

**Cron** (new migration, mirrors `20260326000000` incl. the idempotency guard):

```sql
SELECT cron.unschedule('process-ses-events')
  WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'process-ses-events');
SELECT cron.schedule(
  'process-ses-events', '* * * * *',
  $$SELECT net.http_post(
     url := current_setting('app.settings.supabase_url') || '/functions/v1/process-ses-events',
     headers := jsonb_build_object(
       'Authorization', 'Bearer ' || current_setting('app.settings.service_role_key'),
       'Content-Type', 'application/json'),
     body := '{}'::jsonb)$$);
```

(The events queue is **AWS SQS**, not pgmq — no `pgmq.create`; only this cron schedule +
the `email_logs` column migration ship. Per PLA-720: a PR adding a poller must ship the
migration that schedules it.)

## Event → state mapping

SES **event publishing** payloads use `eventType` (legacy SNS-notification uses
`notificationType`). Lookup key: `email_logs.ses_message_id = event.mail.messageId`.

| `eventType` | `email_logs` update | Terminal? | Side effect |
|---|---|---|---|
| `Delivery` | `status='delivered'`, `delivered_at=delivery.timestamp` — **only if not terminal** | — | — |
| `Bounce` + `bounceType='Permanent'` | `status='bounced'`, `bounced_at`, `bounce_type='Permanent'` | **yes** | upsert `suppressed_addresses` |
| `Bounce` + `Transient`/`Undetermined` | `status='deferred'`, `bounced_at`, `bounce_type` | no | — (a later Delivery overrides) |
| `Complaint` | `status='complained'`, `complained_at` | **yes** | upsert `suppressed_addresses` |
| `Reject` | `status='rejected'` | **yes** | — |
| `Send`,`Open`,`Click`,`DeliveryDelay`,`Subscription`, other | none | — | ack + ignore (Open/Click → PLA-799) |

If no `email_logs` row matches `mail.messageId` (send not yet logged / lost log row),
leave the SQS message for retry up to `maxReceiveCount`, then let it DLQ — do not loop
forever.

**Suppression upsert:** iterate **all** entries of
`bounce.bouncedRecipients[]` / `complaint.complainedRecipients[]` (`.emailAddress`) — the
send is single-recipient today, but the code must be correct if CC/BCC is ever added.
`org_id` + `source_email_id` from the matched `email_logs` row; `reason='hard_bounce'`
(bounce) / `'complaint'`; `ON CONFLICT (address, org_id) DO NOTHING`.

## Idempotency + ordering

SQS is at-least-once; events can arrive duplicated or out of order.

- **Idempotent:** all updates set **absolute** values, so replays are safe; duplicate
  suppression rows are blocked by the unique `(address, org_id)` index.
- **Precedence:** terminal statuses `('bounced','complained','rejected')` must never be
  overwritten by a late `Delivery`. Guard:
  `UPDATE … SET status='delivered', delivered_at=$ts
     WHERE ses_message_id=$id AND status NOT IN ('bounced','complained','rejected')`.
  A **Transient** bounce writes `status='deferred'` (non-terminal), so a genuine later
  Delivery correctly wins. Permanent Bounce / Complaint / Reject always win (they may
  overwrite `sent`/`delivered`/`deferred`).

## AWS infrastructure (manual — documented; no IaC)

Provision once per environment; document in ADR-049 + a runbook:

1. **SES configuration set** (e.g. `playaos-email`) with an **event destination**
   publishing `Delivery, Bounce, Complaint, Reject` to an SNS topic.
2. **SNS topic** `playaos-ses-events`.
3. **SQS queue** `playaos-ses-events` subscribed with **raw message delivery = true**;
   **redrive** → `playaos-ses-events-dlq` (`maxReceiveCount` ≈ 5). **Visibility timeout ≥ 60s**
   — invariant: `visibilityTimeout × maxReceiveCount` must comfortably exceed worst-case
   send→log latency, so a valid event isn't DLQ'd before its `email_logs` row exists.
4. **IAM:** SES send principal may publish to the config set; consumer creds have
   `sqs:ReceiveMessage` + `sqs:DeleteMessage` on the queue.
5. **Trust boundary:** raw delivery strips the SNS signature, so events are **not**
   cryptographically authenticated — the SQS/IAM queue policy is the sole gate. The
   consumer performs destructive side effects (suppression), so as defense-in-depth it
   validates `event.mail.sendingAccountId` against the expected AWS account id before
   acting. Document this as the trust boundary.
6. **Env:** `SES_CONFIGURATION_SET` (send) + `SES_EVENTS_SQS_URL` (consumer) in Supabase
   Edge Function secrets.
7. **LocalStack:** extend `scripts/setup-local.sh` to create the config set, SNS topic,
   SQS queue + DLQ, and subscription for dev/integration tests.

## Testing

- **Deno unit** (`process-ses-events/{parse,map}.test.ts` — **esm.sh-free
  modules only**, so vitest resolves them; confirmed vitest runs `supabase/functions/**`):
  event parser (raw + SNS-envelope), `eventType`→status mapping, precedence guard
  (late Delivery after Permanent bounce blocked; after Transient allowed), idempotent
  replay, multi-recipient suppression builder, unknown-event ack.
- **Send consumer:** `ConfigurationSetName` added iff env set; `MessageId` captured;
  `email_logs` row written for **both** SES and Resend paths; log-write failure swallowed
  (no rethrow). Mock the Supabase client.
- **LocalStack integration:** publish a synthetic SES event to SNS → assert it lands on
  SQS → run the consumer → assert `email_logs` updated + message deleted; malformed event
  → stays on queue → DLQ after `maxReceiveCount`.

## Rollout / backward compatibility

Ship dark. Send-path event emission is gated on `SES_CONFIGURATION_SET`; the consumer is
gated on `SES_EVENTS_SQS_URL`; with both unset, behavior is unchanged and the new cron is
a no-op. The DB migration + log-on-send are safe to ship first (additive columns; a row
with a null `ses_message_id` is inert). Enable by provisioning AWS infra + setting the two
envs.

## Open questions

None blocking. Deferred to PLA-799: recipient column on `email_logs`, Open/Click
tracking, Pinpoint, dashboard. Follow-up (optional): update the stale `db-regen` SKILL.md
path (`src/lib/drizzle/schema/schema.ts` → `packages/db/src/schema/schema.ts`).
