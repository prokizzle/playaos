# Operations Runbook

Quick reference for diagnosing and resolving common failures. Check Sentry first — most errors are logged there with full context.

## Authentication Failures

### Users can't log in (magic link)
1. Check Supabase Auth service status: [Supabase Status](https://status.supabase.com/)
2. Verify `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in Vercel env vars
3. Check Supabase Auth > Email Templates — magic link template may have been modified
4. Check Resend domain verification — magic link emails routed through custom SMTP may bounce

### Users can't log in (Google OAuth)
1. Verify Google OAuth credentials in Supabase Auth > Providers > Google
2. Check redirect URLs match the deployed domain
3. On local: OAuth requires `https://local.wafflecamp.com` (use `pnpm dev:local`)

### "Permission denied" errors after role change
- **Expected behavior**: Role changes take up to 1 hour to propagate (JWT refresh cycle)
- Fix: User signs out and back in to get a fresh token with updated claims
- Verify: Check `custom_access_token_hook` is enabled in Supabase Auth > Hooks
- If hook is disabled, JWT tokens won't contain `user_role` — all role checks fail

### Middleware redirect loops
1. Check `src/lib/supabase/middleware.ts` for route matching issues
2. Verify the user's JWT has `user_role` claim (decode at jwt.io)
3. Common cause: `custom_access_token_hook` disabled or erroring in Supabase

## Payment Webhooks (Givebutter)

### Payments not recording
1. Check Sentry for `webhook` breadcrumbs tagged "Givebutter webhook received"
2. Verify `GIVEBUTTER_WEBHOOK_SECRET` matches the secret in Givebutter dashboard
3. Check Givebutter dashboard > Webhooks > Delivery History for failed deliveries
4. Verify webhook URL points to `/api/webhooks/givebutter` on the correct domain
5. Check Supabase `vendor_payments` or `dues_payments` table for recent rows

### Signature verification failures
- Sentry will log "Invalid Givebutter webhook signature"
- Rotate the secret: update in both Givebutter dashboard and `GIVEBUTTER_WEBHOOK_SECRET` env var
- Redeploy after updating

## Document Signing (Documenso)

### Signing status not updating
1. Check Sentry for Documenso webhook errors
2. Verify `DOCUMENSO_WEBHOOK_SECRET` matches Documenso dashboard
3. Check webhook URL points to `/api/webhooks/documenso`
4. Manually check document status in Documenso dashboard
5. If webhook missed, the signing status can be manually updated in Supabase `member_documents` table

## Email Delivery (Resend)

### Delivery paths and constraints
- `sendEmail()` lives in `packages/portal-data/src/email/client.ts`.
- Direct sends resolve the org email provider, apply enabled Resend template overrides, and write to `email_logs`.
- If `QUEUE_ENABLED` is `all` or contains `email`, emails without attachments are pre-rendered and enqueued instead. This queue path uses the global Resend configuration and does not apply org-specific providers or template overrides.
- Emails with attachments always use the direct send path because the queue consumer does not support attachments.

### Emails not sending
1. Check Resend dashboard for delivery status and bounce rates
2. Verify `RESEND_API_KEY` is valid
3. Check Sentry for "email send failed" errors
4. Verify sender domain DNS records (SPF, DKIM, DMARC) in Resend > Domains
5. Check `QUEUE_ENABLED`: if email queueing is enabled, inspect the queue consumer path before debugging org-specific providers

### Retry pipeline for failed deliveries

> **Partly superseded by [ADR-089](decisions/089-node-scheduled-jobs-invoked-by-pg-cron.md) (PLA-1185).**
>
> - Nothing schedules the retry executor today: no `vercel.json` has a cron entry for `/api/cron/email-retry`, and PLA-1185 PR 3 deletes that portal route.
> - Email retry moves to the pg_cron-invoked `services/api` job path, armed by PLA-1211.
> - PR 3 removes advisory lock `90210` in favour of the run-ledger lease (route) and a per-row `in_progress` claim (rows) — see ADR-089 Risks.
> - The bullets on `email_retries` state and retry timing still hold; the ones on `/api/cron/email-retry` and the advisory lock do not. PR 3 rewrites this section.

- Retry state is stored in `email_retries`.
- The cron only processes rows with status `pending`. `soft_bounced` rows are not auto-retried; use admin `retryEmail()` or `retryAllFailed()` to reset them to `pending` first. Admin retry actions do not requeue `dead` or `suppressed` rows.
- Retry timing comes from `packages/portal-data/src/email/retry-config.ts`: 1 minute, 5 minutes, 15 minutes, 1 hour, 6 hours, then 24 hours, with +/-50% jitter.
- When retries are exhausted, rows move to `dead`.
- **Historical (pre–PLA-1185 PR 3):** `/api/cron/email-retry` called `processDueRetries()` and used advisory lock `90210`. That route is unscheduled and is deleted in PR 3; do not use it for diagnosis. See the callout above and ADR-089.

### Retry cron not running

> **Superseded by [ADR-089](decisions/089-node-scheduled-jobs-invoked-by-pg-cron.md).** These steps target the portal `/api/cron/email-retry` route, which nothing schedules and which PLA-1185 PR 3 deletes. Do not use them to diagnose retries. The runbook for the scheduled-job path ships with PR 3.

1. Verify the request includes `Authorization: Bearer <CRON_SECRET>` or `x-cron-secret: <CRON_SECRET>`.
2. Call the endpoint manually against the portal host:
   ```bash
   curl -H "Authorization: Bearer $CRON_SECRET" https://<portal-host>/api/cron/email-retry
   ```
3. If the response is `401`, check `CRON_SECRET` in the deployed portal environment.
4. If the response is `{ "ok": true, "retried": 0 }`, check for due rows:
   ```sql
   select id, recipient_address, status, retry_count, next_retry_at
   from email_retries
   where status = 'pending'
     and retry_count < 6
     and next_retry_at <= now()
   order by next_retry_at
   limit 20;
   ```
5. If due rows exist but none are processed, check Vercel function logs for `[email-retry-executor]` or a stuck advisory lock.

### Suppressed addresses and hard bounces
- Suppressed addresses live in `suppressed_addresses` and are unique per `(address, org_id)`.
- Addresses are normalized to lowercase before lookup/insert.
- Suppression reasons are `hard_bounce`, `complaint`, and `manual`.
- The suppression helper is idempotent: inserting an already-suppressed address is a no-op.

### Per-domain circuit breaker
- Domain state is stored in `circuit_breaker_state`.
- Valid states are `closed`, `open`, and `half_open`.
- A domain opens after at least 5 tracked attempts when the failure rate is above 50%.
- Open domains are eligible for half-open probing after a 5-minute cooldown.
- Use this table when a specific domain stops receiving retries:
  ```sql
  select domain, state, failure_count, success_count, last_failure_at, opened_at, half_open_at
  from circuit_breaker_state
  order by updated_at desc;
  ```

### Inbound email (interview replies) not forwarding
1. Check `/api/webhooks/resend` route for errors in Sentry
2. Verify Resend webhook is configured for `email.received` events
3. Check `RESEND_WEBHOOK_SIGNING_SECRET` matches

## Cron Jobs

PlayaOS uses pg_cron for scheduled work. Jobs that need Node run through
`public._invoke_scheduled_job()` to `services/api` at
`POST /api/internal/jobs/:job`, then record their outcome in
`scheduled_job_runs`.

Use the focused runbook for current diagnostics:
[Scheduled jobs developer guide](guides/scheduled-jobs.md).

Quick checks:

1. Verify the job is scheduled in `cron.job` and not merely registered as an
   unarmed `cron_<job>()` function.
2. Check `scheduled_job_runs` for the latest `success`, `partial`, `failed`, or
   stuck `running` row.
3. Check API logs for `event: "scheduled_job_run"` and Sentry for job failures.
4. If no ledger row exists, inspect Supabase logs for `_invoke_scheduled_job`
   exceptions and `net._http_response` for 401, 503, timeouts, or Deployment
   Protection responses.

### Legacy (superseded)

<details>
<summary>Waffles-era Vercel Cron routes and the old email-retry route — historical reference only, superseded by ADR-089</summary>

All cron jobs run on Vercel Cron. Check Vercel dashboard > Cron Jobs for execution history.

### Common cron auth pattern
Every cron route validates `Authorization: Bearer <CRON_SECRET>`. If `CRON_SECRET` is missing or wrong:
- Missing: Route returns 500 ("CRON_SECRET not configured")
- Wrong: Route returns 401 ("Unauthorized")

### Cron: Reminders (`/api/cron/reminders`, daily 9am UTC)
- Sends onboarding/payment/travel date reminders
- **If not sending**: Check `CRON_SECRET`, then Resend API key, then Sentry

### Cron: Kitchen Briefing (`/api/cron/kitchen-briefing`, daily 4am UTC)
- Generates daily kitchen prep summary
- **If not sending**: Check Google Calendar API credentials (`admin_google_tokens` table)

### Cron: Stale Bookings (`/api/cron/stale-bookings`, daily 3am UTC)
- Cleans up expired/abandoned bookings
- **If deleting valid bookings**: Check the staleness threshold in the route handler

### Cron: Application Audit (`/api/cron/application-audit`, daily 4am UTC)
- Flags stuck applications
- **If not flagging**: Check the application status thresholds

### Cron: Draft Cleanup (`/api/cron/draft-cleanup`, daily 2am UTC)
- Removes old draft applications
- **If deleting drafts too early**: Check the age threshold (should be 30+ days)

### Cron: Webhook Alerts (`/api/cron/webhook-alerts`, every 6 hours)
- Monitors webhook health and alerts on failures
- **If alerting falsely**: Check the failure threshold and time window

### Cron: Token Expiry (`/api/cron/token-expiry`, daily 6am UTC)
- Checks Google OAuth tokens expiring within 7 days
- **If not alerting**: Check `admin_google_tokens` table has entries with `token_expires_at`
- **If sending too many alerts**: Tokens need manual refresh in the Google Calendar settings page

### Cron: Email Retry (`/api/cron/email-retry`)
- Retries due rows from `email_retries`
- Route comments document hourly intent; verify the actual schedule in Vercel because root `vercel.json` currently has no cron entries
- **If not retrying**: Check `CRON_SECRET`, then due `email_retries.next_retry_at` rows, then Vercel logs for `[email-retry-executor]`
- **If returning 0**: Another invocation may hold advisory lock `90210`, or no pending rows are due yet

</details>

## Database (Supabase)

### RLS policy blocking legitimate queries
1. Test with Supabase Studio SQL editor using `SET ROLE authenticated; SET request.jwt.claims = '...'`
2. Check the specific policy on the table in question
3. Verify the user's JWT contains expected claims (`user_role`, `sub`)
4. Common fix: Add missing policy for the specific operation (SELECT/INSERT/UPDATE/DELETE)

### Migration failures
- **Local**: `supabase db reset` re-runs all migrations from scratch (drops and recreates DB)
- **Production**: Migrations run via `supabase db push` — check Supabase dashboard > Database > Migrations
- **Rollback**: Supabase has no `migrate down`. Write a new forward migration to reverse changes. See [ADR-003](../docs/decisions/003-migration-rollback-strategy.md)
- **Destructive migration stuck**: If a DROP/ALTER fails, check for dependent views, functions, or policies
- **Type generation out of date**: Run `supabase gen types typescript --local > src/types/database.ts` (pipe stdout only — stderr contains connection messages that corrupt the file)

### Before applying destructive migrations to production
1. Back up the affected table/column data
2. Search for code references: `grep -r "column_name" src/`
3. Check for dependent views and functions in Supabase Studio
4. Test locally with `supabase db reset`
5. Apply to staging first if available
6. Flag destructive operations in the PR description

### Service client usage
- `createServiceClient()` bypasses all RLS — use only for cron jobs, webhooks, and admin system operations
- If data appears/disappears unexpectedly, check if a service client is being used where a user client should be

### Canonical event migration

Follow the [canonical event migration preflight and recovery runbook](runbooks/canonical-event-migration.md). Its rehearsal command requires a task-isolated local Supabase stack and always rolls back; never point it at a developer's default database or use it as a production apply command.

## Google Calendar Integration

### Calendar sync broken
1. Check `admin_google_tokens` table for token expiry (`token_expires_at`)
2. If expired: Admin must re-authenticate via `/admin/settings/scheduling` > Google Calendar
3. Check Sentry for Google API 401/403 errors
4. Verify Google Cloud Console: OAuth consent screen approved, Calendar API enabled

## Vercel Deployment

### Build failures
1. Run `pnpm run build` locally to reproduce
2. Common causes: TypeScript errors, missing env vars, import cycle
3. Check Vercel build logs for the specific error

### Environment variables
- All secrets must be set in Vercel dashboard > Settings > Environment Variables
- After adding/changing env vars, redeploy for changes to take effect
  - Key env vars: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `GIVEBUTTER_WEBHOOK_SECRET`, `DOCUMENSO_WEBHOOK_SECRET`, `SENTRY_DSN`
  - Legacy env vars: `CRON_SECRET`. Only the two unscheduled portal cron routes read it, and PLA-1185 PR 3 deletes them; scheduled jobs use a Vault-backed key instead. Leave it set until PR 3 has merged and deployed, then remove it from the Vercel projects. See [ADR-089](decisions/089-node-scheduled-jobs-invoked-by-pg-cron.md).

## Quick Diagnostic Checklist

When something breaks and you don't know where to start:

1. **Check Sentry** — most errors are logged with stack traces and breadcrumbs
2. **Check Vercel logs** — real-time function logs show request/response details
3. **Check Supabase logs** — Database > Logs shows query errors and RLS denials
4. **Check external service dashboards** — Resend, Givebutter, Documenso, Google Cloud Console
5. **Reproduce locally** — `supabase start && pnpm dev` with the same user/scenario
