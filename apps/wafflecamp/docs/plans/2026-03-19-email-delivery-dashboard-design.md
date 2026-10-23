# Admin Email Delivery Dashboard

**Date:** 2026-03-19
**Status:** Approved
**Linear:** WAFW-195

## Goal

Build an admin dashboard showing email delivery health with retry capability, so failed emails are visible and recoverable — preventing silent outages like the Mar 11-18 QStash failure.

## Architecture

Dedicated page at `/admin/email/delivery` combining three data sources (email_logs, QStash API, Resend API) into a unified delivery view. Emails are logged at queue time with template ID + variables, enabling retries without re-fetching the original data.

## Page Layout: `/admin/email/delivery`

### Summary Stats Bar (top)

4 stat cards showing last 7 days:
- **Total Sent** — count of email_logs
- **Delivered** — success rate percentage
- **Failed** — count with red highlight if > 0
- **Pending/Queued** — count of in-progress deliveries

### Delivery Table (main content)

Paginated list combining email_logs + QStash data:
- **Columns:** Recipient, Subject, Type, Status, Sent At, Actions
- **Status badges:** green (delivered), red (failed), yellow (pending), gray (queued)
- **Filters:** status, email type, date range
- **Retry button** on failed rows

### QStash Health Panel (bottom)

- Queue depth (pending messages)
- Recent error rate
- Last successful delivery timestamp
- Link to webhook-alerts cron

## Data Model Changes

Migration: add columns to `email_logs` table:

```sql
ALTER TABLE email_logs ADD COLUMN template_id text;
ALTER TABLE email_logs ADD COLUMN template_variables jsonb;
ALTER TABLE email_logs ADD COLUMN qstash_message_id text;
ALTER TABLE email_logs ADD COLUMN status text DEFAULT 'queued';
ALTER TABLE email_logs ADD COLUMN error text;
ALTER TABLE email_logs ADD COLUMN retry_count integer DEFAULT 0;
```

## Data Flow

### Send (queue time)
1. `sendEmail()` renders HTML, writes email_log with status='queued', template_id, template_variables
2. Publishes to QStash with email_log ID
3. Returns queued success

### Process (QStash callback)
1. QStash delivers to `/api/queue/resend`
2. Processor sends via Resend
3. Updates email_log: status='sent', resend_id
4. On error: updates email_log: status='failed', error message

### Retry
1. Admin clicks "Retry" on failed row
2. Server action reads template_id + template_variables from email_log
3. Re-renders React email template with variables
4. Publishes new QStash job
5. Updates email_log: increments retry_count, status='queued', clears error

## Data Sources

| Source | Purpose | How accessed |
|--------|---------|-------------|
| email_logs | Primary — queued/sent/failed emails | Supabase query |
| QStash API | Delivery status, error details, backfill | `GET /v2/logs` with QSTASH_TOKEN |
| Resend API | Final delivery confirmation | `list-emails` via Resend MCP or API |

## Alerting

Extend the existing `webhook-alerts` cron:
- Check email_logs for failed deliveries in the last 6 hours
- If failure count > threshold (e.g., 3), log to Sentry as warning
- Dashboard health panel shows alert state

## Navigation

Add "Delivery" link to admin email nav alongside existing History, Templates, Preview tabs.

## Template ID Registry

Map email types to renderable templates:

```typescript
const EMAIL_TEMPLATES: Record<string, (vars: Record<string, unknown>) => React.ReactElement> = {
  interview_invite: (vars) => ApplicationStatusEmail({ ...vars, status: "invite_sent" }),
  application_received: (vars) => ApplicationReceivedEmail(vars),
  payment_confirmation: (vars) => PaymentConfirmationEmail(vars),
  // ... etc
};
```

This allows retry to re-render any template from stored variables.

## Implementation Order

1. Migration: add columns to email_logs
2. Update sendEmail() to write email_log at queue time
3. Update QStash processor to update email_log status on delivery/failure
4. Build delivery page UI (stats + table + filters)
5. Build retry server action
6. QStash health panel (API integration)
7. Alerting integration with webhook-alerts cron
