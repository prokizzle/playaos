# Anti-Pattern: Per-row Sentry on a database outage

## Wrong

In a scheduled job that loops over many rows (or camps), catch every database
failure, call `logError` (which captures to Sentry), and continue:

```ts
for (const activity of activities) {
  try {
    await importOne(activity);
  } catch (err) {
    logError(err, { action: "importFailed", extra: { activityId: activity.id } });
  }
}
```

When Postgres is timing out or PostgREST cannot reload its schema cache, every
row fails the same way. One five-hour outage produced hundreds of identical
Sentry events for a single cron.

## Why it breaks

- Noise buries real application bugs.
- Rate limits and quota burn without adding signal.
- The next scheduled run is the correct retry; continuing the loop does not heal
  infrastructure.

## Fix

Detect transient database outages (`57014`, `PGRST002`, connection drops via
`shouldAbortJobOnTransientDbError`) and **rethrow** so the job handler logs
once and returns. Keep per-row `logError` only for application-level failures.

See PLA-1234 / waffles-admin #607.

## Related

- [Feature: Dues and Payments](../../intent/feature-dues-and-payments.md)
- [Decision: Scheduled jobs that need Node](../../decisions/031-node-scheduled-jobs-via-api.md)
