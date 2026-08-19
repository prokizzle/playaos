# 049 — SES delivery-event ingestion via SNS→SQS

> **⚠️ `services/workers` was removed by [ADR-083](083-pg-cron-is-the-only-scheduled-job-path.md).**
> References below to that service describe the state at the time of writing. It duplicated
> scheduled jobs that pg_cron already ran as SQL functions and was never deployed.

- **Status:** Accepted
- **Date:** 2026-07-02
- **Context:** PLA-798 (repurposed), PLA-799 (delivery analytics), PLA-739 (email observability)

## Context

PLA-798 originally proposed an SQS buffer between the pgmq email consumer and the SES
v2 API, for "rate limit + retry". That ticket predates the pgmq email queue
(`20260326000000_create_pgmq_queues.sql`), which already provides durable buffering,
visibility-timeout retry, and a DLQ. An outbound `pgmq → SQS → SES` buffer is therefore
**redundant** — a second queue in series doing pgmq's job — while adding net-new AWS
infra, a new dependency, cross-system DLQ reconciliation, and an email path that
diverges from the other eight pgmq consumers.

The genuine, non-redundant need is the project's delivery dashboard: SES **delivery /
bounce / complaint** events. Those originate inside AWS and pgmq cannot receive them.
Separately, queued emails are currently **not logged at all** — the queue branch of
`packages/portal-data/src/email/client.ts` returns before the `email_logs` insert — so
there is no row to attach a delivery outcome to.

## Decision

Repurpose PLA-798 to **ingest SES events**, not buffer sends.

1. **Send path stays on pgmq.** The existing `process-queue` email consumer keeps
   sending via SES v2. It additionally attaches `ConfigurationSetName`
   (env `SES_CONFIGURATION_SET`, opt-in), captures the returned `MessageId`, and writes
   an `email_logs` row for **both** send paths (SES and the Resend override) — closing
   the pre-existing gap where queued emails were never logged. The log write happens
   **after** a successful send and its failure is **swallowed**, so it adds no new
   duplicate-send window beyond the pipeline's pre-existing at-least-once semantics.

2. **Event path:** SES **configuration set** → **SNS topic** → **SQS queue** (raw
   message delivery) → a new cron-driven Deno edge function `process-ses-events` that
   **drains** SQS (loops `ReceiveMessage` until empty or a per-invocation budget, since
   event volume is ≥2× send volume), matches `email_logs` by `ses_message_id`, updates
   `status`/`delivered_at`/`bounced_at`/`complained_at`/`bounce_type`, and upserts
   `suppressed_addresses` on **permanent** bounce / complaint. Only Permanent bounces,
   Complaints, and Rejects are **terminal**; a Transient/Undetermined bounce writes a
   non-terminal `deferred` status so a genuine later Delivery still wins. SQS redrive →
   DLQ after `maxReceiveCount` (visibility timeout sized so a valid event isn't DLQ'd
   before its `email_logs` row exists).

3. **Pull-based, `aws4fetch`, no `@aws-sdk`.** The consumer mirrors the existing
   edge-function pattern (Supabase `cron.schedule` → `net.http_post` →
   service-role-guarded fn) and signs SQS calls with `aws4fetch` using the AWS JSON
   protocol — the same toolchain the SES-send consumer already uses. We deliberately do
   **not** run an always-on Node SQS long-poller in `services/workers` (it has no deploy
   target today) and do **not** use an SNS→HTTPS webhook (no durable buffer; push model
   is foreign to the current pull-based pipeline).

4. **Manual provisioning.** There is no IaC in the repo. The config set, SNS topic, SQS
   queue + DLQ, subscription, and IAM are provisioned manually and documented; the code
   is gated on `SES_CONFIGURATION_SET` + `SES_EVENTS_SQS_URL` so it ships dark. Dev uses
   LocalStack via `scripts/setup-local.sh`. Prod provisioning runbook (real `aws` CLI →
   env-var values): `docs/runbooks/ses-delivery-event-ingestion-provisioning.md`.

Scope boundary: PLA-798 lands the ingestion pipeline + `email_logs` status columns.
PLA-799 builds analytics/dashboard (and Pinpoint / Open-Click) on top.

## Consequences

- SQS is used only where it is non-redundant with pgmq: **inbound** AWS-originated
  events with their own durable buffer + retry/DLQ.
- Queued emails become logged (closes a pre-existing gap); the send consumer gains a DB
  write and, when the config set is set, a slightly larger SES request body.
- `email_logs` gains additive columns (`ses_message_id`, `status`, `*_at`,
  `bounce_type`) + one index; no RLS change (service-role writes).
- New always-running cron job (`process-ses-events`, 1-minute) and a new edge function
  to operate/monitor; a no-op until the two envs are set.
- Idempotency + terminal-status precedence are handled in the consumer (SQS is
  at-least-once, unordered), not by the queue.
- AWS resources are hand-provisioned and can drift; the ADR + runbook + LocalStack
  script are the source of truth until IaC exists.
- **Trust boundary:** SNS raw-message-delivery strips the SNS signature, so events are
  not cryptographically authenticated — the SQS/IAM queue policy is the sole gate. The
  consumer validates `event.mail.sendingAccountId` as defense-in-depth before its
  destructive suppression write.
- This ADR is **discretionary** — no CLAUDE.md trigger strictly fires (columns are
  additive `text`/`timestamptz`, no new RLS/DROP, no new `packages/*` or `services/*`),
  but a new external-AWS-infra dependency + a new always-on edge function warrant a
  recorded decision.
