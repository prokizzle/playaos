# Anti-pattern: Shared secrets implicitly arm scheduled jobs

## What not to do

Treat unchanged cron definitions as proof that a shared credential change cannot enable a job.
Checking only direct invoker calls misses SQL wrappers that switch from log-only to Node dispatch.

## How it showed up here

PLA-1314's initial no-send ping provisioned `api_base_url` and `scheduled_jobs_key`.
Three existing wrappers already had active schedules and use this condition:

```sql
IF v_armed THEN
  PERFORM public._invoke_scheduled_job('application-audit');
END IF;
```

Their `v_armed` condition reads both nonblank Vault entries. Application audit can send admin
email; webhook and scheduled-job alerts can report to Sentry. Adding credentials therefore
changes job eligibility without a `cron.schedule` call. Review caught the missed indirect callers.
The initial setup was removed before a scheduled tick; the ledger contained only the ping.

## Safer probe

Inventory callers transitively, including the bodies of scheduled SQL functions. For a one-shot
ping with absent shared entries, use a private operator transaction:

1. Confirm neither shared entry exists; stop instead of replacing an existing configuration.
2. Create fixture entries inside the transaction, keeping values in private prepared bindings.
3. Confirm an independent database session still sees zero entries.
4. Invoke `public._invoke_scheduled_job('ping')` and capture its queued request/invocation IDs.
5. Delete only the two fixture IDs before committing. Confirm zero entries remain.
6. Commit, allowing pg_net to deliver the queued ping. Verify HTTP receipt and run ledger.
7. Remove the temporary API key, restore the original deployment and normal domain assignment,
   and verify the closed guard and healthy API. Preserve the cron definitions.

The production repeat verified independent-session invisibility, zero persisted entries,
HTTP 200 and a successful empty-stats ping. No other Node job ran. This procedure is for an
isolated probe; permanent shared-key provisioning remains an explicit job-arming operation.

## Supporting code

- [Indirect dispatchers](../../../supabase/migrations/20260917030000_pla1218_cron_alerts_dispatch.sql)
- [Vault-backed invoker](../../../supabase/migrations/20260914030000_pla1185_scheduled_job_path.sql)
- [No-send ping registry](../../../services/api/src/jobs/registry.ts)
- [Guarded route and ledger](../../../services/api/src/routes/internal/jobs.ts)

## Related

- [Decision: Node scheduled jobs via API](../../decisions/031-node-scheduled-jobs-via-api.md)
- [Operator evidence: PLA-1314](https://linear.app/feelingmindful/issue/PLA-1314)

## Status

- **Created**: 2026-10-12 CDT
- **Status**: Active
