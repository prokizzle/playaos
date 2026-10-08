# 51. Email retry re-send: store rendered HTML on `email_retries`

> **⚠️ `services/workers` was removed by [ADR-083](083-pg-cron-is-the-only-scheduled-job-path.md).**
> References below to that service describe the state at the time of writing. It duplicated
> scheduled jobs that pg_cron already ran as SQL functions and was never deployed.

Date: 2026-07-09

## Status

Accepted

## Context

The email-retry subsystem (`packages/portal-data/src/email/`) was scaffolded but entirely inert:

- **Nothing enqueued** rows into `email_retries` — there were zero INSERT sites, so the table was always empty and the hourly cron (`processDueRetries`) had nothing to process.
- The executor **never re-sent** — it only advanced `retry_count` / `next_retry_at` / `status`.
- `email_logs` stores only metadata (`email_type` category, `subject`, status/tracking timestamps) — **no rendered content, no template id + params, no recipient address**. A failed email therefore **cannot be reconstructed** to re-send from persisted data; the rendered HTML existed only transiently in the in-flight queue payload and was discarded.
- Classification / suppression / circuit-breaker helpers existed but were never called from any path.
- There are two independent send paths — portal `client.ts` (Resend, React-element body, Postgres provider resolution) and the SES worker `services/workers` (html string, DynamoDB resolution) — and `services/workers` is **not importable** from `portal-data`.

To make retries actually re-send, the content to re-transmit must be persisted at send time.

## Decision

**Store the rendered HTML (plus subject + email type) on the `email_retries` row, and re-send it from the cron via the org's provider.**

1. **Schema:** add nullable `subject`, `html`, `email_type` columns to `email_retries` (migration `20260709000000_pla_801_email_retry_payload.sql`). HTML is only stored for failed sends, so the extra width is bounded.
2. **Enqueue on failure** (`retry-enqueue.ts`, called from both `client.ts` send paths): on a send/queue failure, `classifyFailure` the error. **Permanent** failures (5xx / complaint / suppression) → `suppressAddress`, no retry row. **Transient** → render the React element to HTML and INSERT a `pending` retry row carrying the content, `retry_count = 0`, `next_retry_at = getNextRetryAt(0)`. Attachment sends are skipped (stored HTML can't carry attachments).
3. **Re-send** (`retry-executor.ts`): for each due row, re-send the stored `html` through `getEmailProvider(orgId).sendEmail({ ..., html })`. To carry pre-rendered HTML, `SendEmailParams` gains an `html?` alternative to `react?` (both providers send `html` when present). Success → `status = "delivered"` (terminal); a re-failure advances `retry_count` and reschedules, → `"dead"` at the backoff cap. Rows without stored content (legacy) are retired to `"dead"`.

## Consequences

- Retries now actually re-send, synchronously observing success/failure so the backoff schedule works.
- `email_retries` rows for failed sends carry the full HTML — acceptable since retries are the exception, not the norm.
- **Scope (Slice 1):** covers the `portal-data` send paths (Resend/SMTP + queue-enqueue failure). Failures that happen inside the SES worker consumer, and SES bounce/complaint events (`process-ses-events`), are **not yet** wired into the retry registry or the circuit breaker — that is the Slice 2 follow-up.
- Permanent-failure detection at enqueue relies on an SMTP code, which the provider throw path rarely carries; most direct-send failures classify as transient and retry. Precise permanent detection comes from the SES bounce events (Slice 2).

## Alternatives considered

- **Reconstruct from `email_logs`** — impossible: it stores neither content nor template+params, and `email_type` is a category, not a renderable template id.
- **Separate `email_retry_payloads` table** — keeps `email_retries` lean but adds a table + join for no benefit at this volume; the content column on the retry row is simpler.
- **Re-enqueue to the message queue** — the queue consumer doesn't report per-send success back synchronously, so the executor couldn't advance the backoff on a re-failure. Direct provider send keeps the loop observable.

## Note (2026-10-07): `email_retries` is the only retry system

The Waffles cutover briefly added a second retry path that re-sent from `email_logs` (`retry-registry.ts`, `retry-template-ids.ts`). That path was removed before merge, so this ADR still describes the only retry system:

- `sendEmail` (`email/client.ts`) sends every failure that is not immediate, on both the queue path and the direct path, through one `recordRetry` helper into `email_retries`. The executor (`retry-executor.ts`) is the only code that re-sends.
- The admin delivery tab (`email/admin-delivery.ts`, the `/email/delivery` routes) reads `email_retries` only. Its tabs are:
  - failed: `dead`, `soft_bounced`, `hard_bounced`, `complained`, `suppressed`;
  - queued: `pending`, `in_progress`;
  - succeeded: `delivered`;
  - retried: `retry_count > 0`.
- The tab's admin actions are limited:
  - "Retry one" only makes a `pending`, `dead` or `soft_bounced` row with stored HTML due again. It sends nothing itself.
  - "Retry all" runs `processDueRetries(orgId)` with a 30s budget.
  - "Dismiss" marks a pending row `dead`.
- `email_logs` gained `template_id`, `template_variables`, `recipient_email`, `error`, `retry_count` and `created_at` (migration `20261007130006_email_delivery_retry_evidence.sql`). These columns hold evidence imported from Waffles; nothing re-sends from them. A Waffles `failed` log imports as `legacy_failed`, and `queued`/`retrying` import as `legacy_unsent`. Both are terminal, so a migrated log can never cause a duplicate send. `template_variables` can contain personal data and link tokens, and admins can read it.
