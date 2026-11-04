import { acquireJobLease, finishJobRun } from "@playa-os/db";
import { isDemoMode } from "@playa-os/portal-data/demo-mode";
import { Hono } from "hono";
import { z } from "zod";

import { getScheduledJob } from "../../jobs/registry";
import { logger } from "../../lib/logger";
import { captureException } from "../../lib/sentry";
import { scheduledJobKey } from "../../middleware/scheduled-job-key";

/**
 * `maxDuration` exported by `app/api/internal/jobs/[job]/route.ts`. Next needs that
 * export to be a literal, so it can't import this; a test keeps the two equal.
 */
export const ROUTE_MAX_DURATION_SECONDS = 60;

/** `timeout_milliseconds` in `_invoke_scheduled_job()` (migration 20260914030000). A test keeps the two equal. */
export const PG_NET_TIMEOUT_MS = 60_000;

/**
 * Lease on the `scheduled_job_runs` row. It must outlive any live run, or the next
 * tick reaps the lease and starts an overlapping run: 60 s maxDuration + 60 s pg_net
 * timeout = 120 s, plus 30 s margin for cold start and the ledger writes.
 */
export const SCHEDULED_JOB_LEASE_MS = ROUTE_MAX_DURATION_SECONDS * 1000 + PG_NET_TIMEOUT_MS + 30_000;

const invocationSchema = z
  .object({
    invocationId: z.string().uuid(),
    scheduledAt: z.string().datetime(),
    target: z.object({ orgId: z.string().uuid(), broadcastId: z.string().uuid() }).strict().optional(),
  })
  .strict();

/**
 * Machine-only route for pg_cron → `_invoke_scheduled_job()` → pg_net (PLA-1185,
 * ADR-089). Mounted at `/api/internal/jobs`, outside `/api/v1` and OpenAPI.
 *
 * The key check runs before the job lookup, so unauthenticated callers can't
 * enumerate job names. An error before the lease is taken (e.g. the database is
 * down) goes to the global error handler, which reports it to Sentry.
 */
const internalJobs = new Hono();

internalJobs.use("*", scheduledJobKey());

internalJobs.post("/:job", async (c) => {
  const name = c.req.param("job");
  const job = getScheduledJob(name);
  if (!job) {
    return c.json({ error: "unknown_job" }, 404);
  }

  const raw: unknown = await c.req.json().catch(() => undefined);
  const parsed = invocationSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: "invalid_body", details: parsed.error.flatten() }, 400);
  }
  const { invocationId, target } = parsed.data;
  if ((name === "broadcast-preparation") !== Boolean(target)) {
    return c.json({ error: "invalid_job_target" }, 400);
  }

  if (!job.demoSafe && isDemoMode()) {
    logger.info({ level: "info", event: "scheduled_job_skipped", job: name, invocationId, reason: "demo_mode" });
    return c.json({ status: "skipped", reason: "demo_mode" }, 200);
  }

  const runId = await acquireJobLease(name, invocationId, SCHEDULED_JOB_LEASE_MS);
  if (!runId) {
    logger.info({ level: "info", event: "scheduled_job_skipped", job: name, invocationId, reason: "already_running" });
    return c.json({ status: "skipped", reason: "already_running" }, 200);
  }

  const startedAt = Date.now();
  try {
    const result = await job.run({ deadlineAt: startedAt + job.budgetMs, ...(target ? { target } : {}) });
    await finishJobRun(runId, result.status, result.stats);
    logger.info({
      level: "info",
      event: "scheduled_job_run",
      job: name,
      runId,
      invocationId,
      status: result.status,
      durationMs: Date.now() - startedAt,
      stats: result.stats,
    });
    return c.json({ status: result.status, runId, stats: result.stats }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    try {
      await finishJobRun(runId, "failed", {}, message);
    } catch (ledgerErr) {
      // The run's lease was reaped (or the database is gone). Nothing more to record.
      logger.error({
        level: "error",
        event: "scheduled_job_ledger_write_failed",
        job: name,
        runId,
        invocationId,
        error: ledgerErr instanceof Error ? ledgerErr.message : String(ledgerErr),
      });
    }
    captureException(err, { job: name, runId, invocationId });
    logger.error({
      level: "error",
      event: "scheduled_job_run",
      job: name,
      runId,
      invocationId,
      status: "failed",
      durationMs: Date.now() - startedAt,
      error: message,
    });
    return c.json({ status: "failed", runId }, 500);
  }
});

export { internalJobs };
