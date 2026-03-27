# Supabase Queues (pgmq) Integration — Design Spec

**Issue:** PLA-163
**Date:** 2026-03-26
**Status:** Approved

## Goal

Replace fire-and-forget patterns across email, push notifications, webhook side effects, admin notifications, and analytics with durable queued delivery using Supabase Queues (pgmq). This gives guaranteed delivery, automatic retry, dead letter queues for failed messages, and observability into processing state.

## Scope

Five queues covering all external HTTP side effects in the codebase. Webhook DB transactions remain synchronous — only the side effects (email, push, analytics) that follow successful transactions are queued.

## Architecture

### Queues

| Queue | Producer | Consumer | Poll Interval | Max Retries | Visibility Timeout |
|-------|----------|----------|--------------|-------------|-------------------|
| `email_queue` | `sendEmail()` | Edge Function | 60s | 3 | 30s |
| `push_queue` | `sendPush()` | Edge Function | 60s | 3 | 30s |
| `webhook_side_effects_queue` | Givebutter webhook handler | Edge Function | 60s | 5 | 30s |
| `admin_notification_queue` | `notifyAdminsOfMemberChange()` | Edge Function | 60s | 3 | 30s |
| `analytics_queue` | `identifyFromDb()` / `track()` | pg_cron + pg_net | 60s | 3 | 30s |

Each queue has a corresponding dead letter queue (`email_queue_dlq`, `push_queue_dlq`, etc.).

### Data Flow

1. Server action or webhook handler calls existing function (`sendEmail`, `sendPush`, etc.)
2. If `QUEUE_ENABLED` includes this queue, function enqueues a JSON message to pgmq instead of making the HTTP call
3. Consumer (Edge Function invoked by pg_cron via pg_net, or pg_cron + plpgsql for analytics) polls the queue
4. Consumer reads a batch (up to 10 messages), processes each, deletes on success
5. On failure: message visibility timeout expires and it becomes available for retry. Retry count is tracked in message metadata.
6. After max retries: message moved to DLQ, failure logged to `email_logs` or `notification_log` with `status: 'dlq'`

### Webhook Side Effects — Queue Only Side Effects

Givebutter webhook processing has two phases:

- **Phase 1 (synchronous):** DB transaction — upsert payment, record dues, auto-activate members, update webhook_logs. This remains in the request path. Givebutter gets an honest HTTP status code.
- **Phase 2 (queued):** Side effects — confirmation email and push notification via `webhook_side_effects_queue`, plus analytics tracking via `track()` (which routes to `analytics_queue` when enabled). Contact identify runs before enqueue in the producer. Admin notifications for refunds use `admin_notification_queue` separately.

## Producer Design

### `src/lib/queue/producer.ts`

Single helper function:

```typescript
async function enqueue(
  queueName: QueueName,
  payload: Record<string, unknown>,
  options: { orgId: string; priority?: number }
): Promise<{ msgId: number }>
```

Uses `createServerSupabaseClient().rpc()` to call `pgmq.send()`.

### Email Queue Payloads — Pre-rendered HTML

Email templates contain React components which are not serializable. The producer pre-renders to HTML at enqueue time using `@react-email/render`, then the consumer is a simple HTTP dispatcher.

```typescript
// Email queue payload
{
  type: "email",
  to: "user@example.com",
  subject: "Payment received",
  emailType: "payment_confirmation",
  html: "<html>...pre-rendered...</html>",
  memberId: "profile-uuid",
  orgId: "org-uuid",
  replyTo?: "reply@example.com",
  broadcastId?: "broadcast-uuid",
  retryCount: 0
}
```

Other queue payloads are plain JSON (userIds, title, body, category, etc.) — no special serialization needed.

### Feature Flag: `QUEUE_ENABLED`

Environment variable controlling which queues are active. Format: comma-separated queue names or `all`.

- Empty or unset: all functions execute directly (current behavior)
- `email`: only email goes through queue
- `email,push`: email and push queued, rest direct
- `all`: everything queued

This allows incremental rollout and instant rollback.

## Consumer Design

### Edge Function Consumers

One Edge Function per consumer tier (user-facing 30s, background 60s) or per queue. Each invocation:

1. `pgmq.read(queue, 30, 10)` — read up to 10 messages with 30s visibility timeout
2. Process each message (call Resend API, OneSignal API, etc.)
3. On success: `pgmq.delete(queue, msg_id)`
4. On failure:
   - Increment `retryCount` in message body
   - If `retryCount >= maxRetries`: `pgmq.send(dlq_queue, message)` then `pgmq.delete(queue, msg_id)`
   - Otherwise: let visibility timeout expire naturally (message becomes available for next poll)
5. Return summary of processed/failed counts

### Email Consumer

- Receives pre-rendered HTML
- Calls Resend API with the HTML body (or uses org-resolved provider)
- On success: logs to `email_logs` with `status: 'sent'`
- On DLQ: logs to `email_logs` with `status: 'dlq'`

### Push Consumer

- Receives userIds, title, body, category, data
- Calls OneSignal API via existing `sendOneSignalNotification()`
- Logs to `notification_log` as today

### Webhook Side Effects Consumer

- Receives a composite payload with the data needed for each side effect
- Processes email, push, analytics identify, and admin notification for a single webhook event
- Each sub-task is independent — a push failure doesn't block email delivery

### Analytics Consumer (pg_cron + pg_net)

- pg_cron runs a plpgsql function every 60s
- Function reads from `analytics_queue`, calls PostHog/Segment via `pg_net.http_post()`
- Deletes on 2xx response, leaves for retry otherwise

### Scheduling (pg_cron)

A single `process-queue` Edge Function handles all queues. pg_cron invokes it with a JSON body specifying which queue to process.

```sql
-- User-facing queues: every 30s
SELECT cron.schedule('process-email-queue', '30 seconds',
  $$SELECT pg_net.http_post(
    'https://<project>.supabase.co/functions/v1/process-queue',
    '{"queue":"email"}',
    'application/json'
  )$$);
SELECT cron.schedule('process-push-queue', '30 seconds',
  $$SELECT pg_net.http_post(
    'https://<project>.supabase.co/functions/v1/process-queue',
    '{"queue":"push"}',
    'application/json'
  )$$);

-- Background queues: every 60s
SELECT cron.schedule('process-webhook-fx', '60 seconds',
  $$SELECT pg_net.http_post(
    'https://<project>.supabase.co/functions/v1/process-queue',
    '{"queue":"webhook_side_effects"}',
    'application/json'
  )$$);
SELECT cron.schedule('process-admin-notif', '60 seconds',
  $$SELECT pg_net.http_post(
    'https://<project>.supabase.co/functions/v1/process-queue',
    '{"queue":"admin_notification"}',
    'application/json'
  )$$);

-- Analytics: pg_cron + plpgsql directly (no Edge Function)
SELECT cron.schedule('process-analytics', '60 seconds',
  $$SELECT process_analytics_queue()$$);
```

## Observability

### Admin Page: `/admin/settings/queues`

Protected by `super_admin` role. Shows:

- **Queue overview table:** name, current depth, DLQ depth, oldest message age, messages processed (last hour)
- **DLQ viewer:** expandable rows showing failed message payload, error, retry count, timestamp
- **Actions:** "Retry" button moves a DLQ message back to its main queue. "Purge" clears a DLQ after investigation.

Metrics sourced from `pgmq.metrics(queue_name)` and `pgmq.metrics_all()`, exposed via tRPC query on the API service.

### Logging Integration

- Failed messages log to existing `email_logs` / `notification_log` tables with appropriate status
- Edge Function execution logs visible in Supabase Dashboard
- DLQ depth is the natural hook for future alerting (not in scope for phase 1)

## Files to Create

- `src/lib/queue/producer.ts` — `enqueue()` helper
- `src/lib/queue/types.ts` — queue name enum, payload types per queue
- `src/lib/queue/config.ts` — `isQueueEnabled()` check, queue constants (max retries, batch size)
- `supabase/functions/process-queue/index.ts` — single Edge Function consumer (dispatches by `queue` param)
- `supabase/migrations/019-create-pgmq-queues.sql` — pgmq extension, queue creation, pg_cron schedules
- `src/app/(portal)/admin/settings/queues/page.tsx` — admin observability page

## Files to Modify

- `src/lib/email/client.ts` — `sendEmail()` enqueues pre-rendered HTML when queue enabled
- `src/lib/notifications/push.ts` — `sendPush()` enqueues when queue enabled
- `src/lib/notifications/logistics.ts` — `notifyAdminsOfMemberChange()` enqueues when queue enabled
- `src/lib/webhooks/givebutter.ts` — post-transaction side effects enqueue to respective queues
- `src/lib/analytics/identify-from-db.ts` — `identifyFromDb()` enqueues when queue enabled

## Testing Strategy

- **Unit tests** for `enqueue()` — mock Supabase RPC, verify payload shape
- **Unit tests** for email HTML pre-rendering — verify each `emailType` produces valid HTML
- **Integration tests** for consumer logic — mock external APIs (Resend, OneSignal), verify read → process → delete flow
- **Existing tests unaffected** — `QUEUE_ENABLED` unset in test env means current direct-execution behavior

## Rollout Plan

1. **Migration:** Enable pgmq extension, create 5 queues + 5 DLQs, set up pg_cron schedules
2. **Deploy producers:** Behind `QUEUE_ENABLED` unset — code ships but doesn't activate
3. **Deploy consumers:** Edge Functions deployed to Supabase, idle until messages arrive
4. **Enable email queue first:** `QUEUE_ENABLED=email` — monitor DLQ for a day
5. **Enable remaining queues incrementally:** push → webhook → admin → analytics
6. **Remove feature flag:** Once all queues stable for a week, remove direct-execution code paths

**Rollback:** Set `QUEUE_ENABLED` to empty. No new messages enqueued. Running consumers drain remaining messages. DLQ messages preserved.
