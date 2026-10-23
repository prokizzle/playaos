# Givebutter Queue Runbook

Use this runbook for Givebutter pgmq operations during webhook replay, refund reconciliation, and orphan code cleanup after the Phase 3 dispatch consumer is deployed.

## Queues

- `gb_webhook_replay` — webhook payloads pending replay from admin retry or failed-activity sync.
- `gb_refund_apply` — refunds detected by transaction reconciliation.
- `gb_orphan_code_cleanup` — Givebutter discount codes orphaned by create rollback failures.

## Inspect Queue Depth

Run in Supabase SQL editor or `psql` with a service/admin connection:

```sql
SELECT 'gb_webhook_replay' AS queue, count(*) AS depth FROM pgmq.q_gb_webhook_replay
UNION ALL
SELECT 'gb_refund_apply' AS queue, count(*) AS depth FROM pgmq.q_gb_refund_apply
UNION ALL
SELECT 'gb_orphan_code_cleanup' AS queue, count(*) AS depth FROM pgmq.q_gb_orphan_code_cleanup;
```

## Inspect Failures

```sql
SELECT *
FROM pgmq.a_gb_webhook_replay
ORDER BY archived_at DESC
LIMIT 50;

SELECT *
FROM pgmq.a_gb_refund_apply
ORDER BY archived_at DESC
LIMIT 50;

SELECT *
FROM pgmq.a_gb_orphan_code_cleanup
ORDER BY archived_at DESC
LIMIT 50;
```

## Inspect Stuck Messages

Before the full Phase 3 dispatch consumer is deployed, the Edge Function runs in partial-dispatch mode: it deletes
explicit smoke-test payloads, processes `gb_orphan_code_cleanup` and `gb_refund_apply`, preserves valid
`gb_webhook_replay` production payloads, and archives malformed or repeatedly-read replay payloads after 8 idle reads.
A growing `read_ct` can be expected for the replay queue in this window; confirm dispatch status before purging.

```sql
SELECT msg_id, read_ct, enqueued_at, vt, message
FROM pgmq.q_gb_webhook_replay
WHERE read_ct > 3
ORDER BY read_ct DESC, enqueued_at;

SELECT msg_id, read_ct, enqueued_at, vt, message
FROM pgmq.q_gb_refund_apply
WHERE read_ct > 3
ORDER BY read_ct DESC, enqueued_at;

SELECT msg_id, read_ct, enqueued_at, vt, message
FROM pgmq.q_gb_orphan_code_cleanup
WHERE read_ct > 3
ORDER BY read_ct DESC, enqueued_at;
```

## Redrive From Archive

After the underlying bug, external outage, or dispatch rollout gap is fixed, redrive only the affected messages. Adjust the timestamp and queue name for the incident.

```sql
SELECT public.givebutter_queue_send('gb_webhook_replay', message)
FROM pgmq.a_gb_webhook_replay
WHERE archived_at >= '2026-06-04T00:00:00Z';
```

For refunds:

```sql
SELECT public.givebutter_queue_send('gb_refund_apply', message)
FROM pgmq.a_gb_refund_apply
WHERE archived_at >= '2026-06-04T00:00:00Z';
```

For orphan cleanup:

```sql
SELECT public.givebutter_queue_send('gb_orphan_code_cleanup', message)
FROM pgmq.a_gb_orphan_code_cleanup
WHERE archived_at >= '2026-06-04T00:00:00Z';
```

## Purge Stuck Messages

Use purge only after confirming the message is malformed, obsolete, or has already been handled manually. Capture the payload in incident notes before deleting.

```sql
DELETE FROM pgmq.q_gb_webhook_replay WHERE msg_id = 123;
DELETE FROM pgmq.q_gb_refund_apply WHERE msg_id = 123;
DELETE FROM pgmq.q_gb_orphan_code_cleanup WHERE msg_id = 123;
```

## Common Failures

- `webhook_log_id` not found — archive or purge the message after confirming the log was intentionally removed; otherwise escalate because webhook logs should be retained.
- `gb_refund_apply` payment lookup or update error — classify before action:
  - Transient (network timeouts, Supabase 5xx, rate limiting): let visibility timeout retries continue. If sustained longer than 30 minutes, pause the reconciliation cron and escalate with queue depth and recent Supabase response details.
  - Non-transient (constraint violations, validation/not-found mismatches, corrupted local data): do not rely on retries. Escalate immediately with full error details, fix the underlying data, then redrive or archive the affected message.
- `gb_refund_apply` message with no local payment row — the consumer archives it because reconciliation should only enqueue known local transactions.
- Scholarship reverted after refund — search Edge Function logs for `Scholarship <id> reverted after refund` or app logs for `applyRefundToPayment.scholarshipRevert`. Confirm whether the member should receive a usable scholarship again. If yes, reactivate the associated Givebutter discount code in the Givebutter dashboard or API, then run the per-row scholarship refresh action in admin so the local snapshot reflects the remote state.
- Givebutter `404` on `gb_orphan_code_cleanup` — code is already gone. The consumer treats this as success and deletes the message.
- `GIVEBUTTER_API_READONLY=true` or missing `GIVEBUTTER_API_TOKEN` on `gb_orphan_code_cleanup` — the consumer preserves the message. Fix the environment before redriving or purging.
- Repeated validation failures — treat as permanent until engineering reviews the payload shape. Do not redrive unchanged messages.

## Escalation Data

Include the following in the incident note:

- Queue name and depth.
- Affected `msg_id` values and `read_ct`.
- Message payloads for archived or purged rows.
- Related `webhook_logs.id`, `payments.transaction_id`, or `scholarships.givebutter_discount_code_id`.
- Recent Edge Function logs for `givebutter-queue-consumer`.

## Related Runbooks

The SES email pipeline uses AWS SQS and Lambda, not pgmq. Email queue redrive commands live in `CLAUDE.md`. Keep the systems separate:

- AWS SQS/Lambda owns email delivery.
- Supabase pgmq/Edge Function owns Givebutter sync and reconciliation state.
