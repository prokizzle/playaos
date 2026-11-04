# Decision: Scheduled jobs that need Node run on services/api, invoked by pg_cron

## Context

PLA-1185 maps waffles-admin's 16 scheduled jobs onto PlayaOS. Decision 025 allowed two ways to
run scheduled work: a plpgsql function, or a queue drained by the Edge `process-queue` function.
Five Waffles jobs need neither SQL nor Edge: email retry, reminders, kitchen briefing,
Givebutter reconciliation, and Givebutter webhook-activity import. They need `@playa-os/portal-data`,
a camp's own email provider, the AI SDK or a Givebutter API key. Google token health is different:
an Edge function already refreshes `admin_google_tokens`, and PLA-1216 moves it onto the Node path
only so it shares the run ledger, key, and arming contract. pg_cron runs only SQL, and Edge
Functions cannot import workspace packages.

## Decision

- **One scheduler, three paths.**
  - pg_cron → plpgsql function.
  - pg_cron → `_invoke_queue_worker()` → Edge consumer.
  - **New:** pg_cron → `_invoke_scheduled_job('<job>')` → `services/api`
    `POST /api/internal/jobs/:job` → portal-data. The invoker reads Vault `api_base_url` and
    `scheduled_jobs_key` and posts through pg_net.
- **The Node path only when a job needs it:** portal-data logic, rendered or per-camp-provider
  email, the AI SDK, or vendor credentials only Node can resolve.
- **The contract.**
  - Its own key, never `queue_worker_key`.
  - A hashed, timing-safe key check that fails closed: 503 when the key is unset, 401 on a mismatch.
  - A static job registry as the only handler, with a no-op `ping` for the arming probe.
  - A `scheduled_job_runs` ledger whose lease outlasts `maxDuration` plus the pg_net timeout.
  - A watchdog that also alerts on a job that never ran, and Sentry on failure.
  - No `cron.schedule` until a job's own arming step.
- **Per-camp jobs.** Camps run one at a time, each in its own try/catch. The year is the active camp
  year, and a camp without one is skipped. Never `getDefaultOrgId` or env camp identity.
- **`/api/internal/*` is machine-only** and never a product surface. `/api/public`
  already sits outside `/api/v1`, so it is not the first mount there. (PLA-1220
  retired the prior `/api/webhooks/db` example.)
- **Amends decision 025 / ADR-083** in three places: its decision that scheduled work is SQL or a
  queue with no Node service (a job that needs Node now runs its handler on `services/api`), the
  risk that such a path would have to be rebuilt, and the token-expiry re-enable path, which now
  runs on the Node path (PLA-1216).
- **The mapping of record** for all 16 Waffles jobs, with a decision and ticket per job, is in
  ADR-089.

**Rejected:**
- A Deno re-implementation: forks portal-data, loses camp email providers, resets the retry cap.
- Re-queueing email from SQL: same provider loss.
- Vercel Cron: a second scheduler.
- A portal-hosted endpoint: a per-camp host, behind portal auth.
- Reusing `queue_worker_key`: puts the Edge credential in Vercel.
- One POST per camp from SQL: no shared ledger or deadline.

See [ADR-089](../../docs/decisions/089-node-scheduled-jobs-invoked-by-pg-cron.md).

## Outcomes

- **2026-10-12 CDT / 2026-10-13 UTC (PLA-1314):** production no-send ping verified.
  The first successful probe exposed an indirect arming boundary: existing application-audit,
  webhook-alerts and scheduled-job-alerts functions dispatch Node jobs when both shared Vault
  entries exist. Provisioning those entries changes eligibility even with identical cron rows.
  Removed the committed entries and restored the API; only the probe had executed.
  Repeated the probe with fixture entries created and deleted inside one transaction. A second
  session observed zero entries, and zero persisted after commit. pg_net request `530229`
  returned HTTP 200; run `3328aeb7-b732-4ae2-b29d-639d1db14d24` completed `success` with empty stats.
  Removed the temporary API key and promoted the original deployment; the machine route again
  fails closed with 503. All 25 cron definitions stayed unchanged, with no non-ping Node runs.
  [Operator evidence: PLA-1314](https://linear.app/feelingmindful/issue/PLA-1314).

- **2026-09-14 (PLA-1185 PR 1):** decision and mapping recorded, with nothing built or scheduled.
  - Per-camp audit warnings: PR #1957.
  - The switched-off path and the email-retry executor fixes: PLA-1185 PR 3.
  - Arming email retry: PLA-1211.
  - Application-audit and webhook-alerts stay log-only until PLA-1218.
- **2026-09-16 (PLA-1214):** `member-reminders` job registered (unarmed) with per-camp
  `reminder_settings` / `reminder_sends` ledger. Replaces `getDefaultOrgId` cron toggles.
- **2026-09-16 (PLA-1215):** `kitchen-briefing` job registered (unarmed) with per-camp
  `kitchen_briefing_settings` / `kitchen_briefing_sends` ledger. Claims before AI; skips empty menus; camp-local date.
- **2026-09-17 (PLA-1234):** Givebutter webhook-activity import aborts on transient DB
  outages (`57014` / `PGRST002` / connection drops) so Sentry gets one job failure, not one
  event per activity.
- **2026-09-17 (PLA-1220):** Retire PLA-328 `trg_member_status_change` /
  `handle_member_status_change` and `/api/webhooks/db` — prod GUCs were unset (silent skip);
  receiver was acknowledge-only.
- **2026-09-17 (PLA-1218):** SQL cron audits soft-dispatch Node jobs when Vault is armed —
  `application-audit` (admin digests), `webhook-alerts` + `scheduled-job-alerts` (Sentry).
  Postgres WARNINGs remain; schedules unchanged.
- **2026-09-16 (PLA-1216):** `google-token-health` job registered (unarmed); Edge
  `cron-token-expiry` removed. Parity scope `admin_google_tokens` only. Does not block
  Waffles cutover — arm when first calendar admin connects or Phase 3 imports rows.
- **2026-11-03 (playa-0i3qp.11.4.4):** `member-reminders` and `kitchen-briefing` fan out over
  published events instead of active camp years; both ledgers claim per event (ADR-128).

## Outcomes — Wafflecamp scheduler retirement (2026-10-27)

The maintained Wafflecamp app registers no Vercel schedules. Retained legacy handlers
still authenticate before checking the backend; canonical PlayaOS scheduling and
job arming are unchanged. The obsolete `waffles-playaos-web` project and live
`waffles-admin` project had inherited schedules disabled after verifying the
live backend is `playaos`. No legacy worker credentials were added.

## Related

- [Feature: Camp websites](../intent/feature-camp-websites.md)

- [Anti-pattern: Shared secrets implicitly arm scheduled jobs](../knowledge/anti-patterns/shared-secrets-implicitly-arm-jobs.md)

- [Feature: Communications](../intent/feature-communications.md)
- [Feature: Reporting and Audit](../intent/feature-reporting-and-audit.md)
- [Feature: Dues and Payments](../intent/feature-dues-and-payments.md)
- [Decision: pg_cron SQL Functions Are the Only Scheduled-Job Path](025-pg-cron-scheduled-jobs.md) — amended by this decision
- [Decision: API Paradigm](010-api-paradigm.md) — `/api/internal/*` carve-out
- [Pattern: Background Queue Work](../knowledge/patterns/background-queue-work.md)
- [Anti-Pattern: Server Clock As Camp Year](../knowledge/anti-patterns/server-clock-as-camp-year.md) — why per-camp jobs use the active camp year
- [Anti-Pattern: Unscoped Tenant Query](../knowledge/anti-patterns/unscoped-tenant-query.md) — why every job query and join is filtered by `orgId`
- [Anti-Pattern: Per-row Sentry on a database outage](../knowledge/anti-patterns/per-row-sentry-on-db-outage.md)
- ADRs: [069](../../docs/decisions/069-queue-worker-vault-and-loud-failure.md), [083](../../docs/decisions/083-pg-cron-is-the-only-scheduled-job-path.md), [089](../../docs/decisions/089-node-scheduled-jobs-invoked-by-pg-cron.md)

## Status
- **Created**: 2026-09-14 (Phase: Build)
- **Status**: Accepted
- **Updated**: 2026-09-17 (PLA-1234 abort-on-outage; PLA-1220 retire PLA-328 db webhook; PLA-1218 cron alert dispatch)