### Scheduled-job lease and key check use @prokizzle/pg-cron-http-jobs (ADR-140)

The run-ledger lease (`acquireJobLease` / `finishJobRun` in `@playa-os/db`) and the `/api/internal/jobs` bearer check now call `@prokizzle/pg-cron-http-jobs`. Behaviour is unchanged: same table, same SQL shape, same 503/401 responses. The lease's reap and insert are now two statements instead of one transaction; the partial unique index still allows only one running row per job. The route, job registry, `_invoke_scheduled_job()` and `cron_scheduled_job_alerts()` stay in PlayaOS.
