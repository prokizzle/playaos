/**
 * Run ledger for Node scheduled jobs (PLA-1185, ADR-089).
 *
 * pg_cron invokes these jobs through pg_net, which is fire-and-forget: the cron run
 * succeeds once the request is queued, whatever the handler then does. So each run
 * records itself in `scheduled_job_runs`, and `cron_scheduled_job_alerts()` reads it.
 *
 * The `running` row is also the lease. A partial unique index allows one per job, so
 * overlapping invocations cannot both run. It replaces the email retry executor's
 * session advisory lock, which could be released on a different pooled connection
 * than the one that took it.
 *
 * The lease guards only callers that go through `acquireJobLease`. Code that calls a
 * job's domain function directly (an admin action, a script) is not covered.
 */

import { sql } from "drizzle-orm";

import { dbAdmin } from "./client";

export type ScheduledJobRunStatus = "running" | "success" | "partial" | "failed";

/**
 * Start a run of `job`. Returns the run id, or `null` when another run of the same
 * job holds an unexpired lease.
 *
 * `leaseMs` must be longer than a live run can last: the route's `maxDuration` plus
 * the pg_net timeout. A lease that expires under a live run lets the next
 * invocation reap it and start a second, overlapping run.
 *
 * Expired leases are reaped first, in the same transaction. A killed function never
 * finishes its row, and without the reap that `running` row would block the job
 * forever. The reaped row becomes `failed` with error `lease_expired`, which the
 * alerts report as `run_failed`.
 */
export async function acquireJobLease(job: string, invocationId: string, leaseMs: number): Promise<string | null> {
  if (!Number.isInteger(leaseMs) || leaseMs <= 0) {
    throw new RangeError(`acquireJobLease(${job}): leaseMs must be a positive integer, got ${leaseMs}`);
  }

  return dbAdmin.transaction(async (tx) => {
    await tx.execute(sql`
      UPDATE scheduled_job_runs
      SET status = 'failed', error = 'lease_expired', finished_at = now()
      WHERE job = ${job} AND status = 'running' AND lease_expires_at < now()
    `);

    // A live run's row trips the partial unique index; DO NOTHING turns that into
    // zero returned rows instead of an error. The lease uses the database clock,
    // the same clock the reap above and the alerts compare against.
    const rows = await tx.execute<{ id: string }>(sql`
      INSERT INTO scheduled_job_runs (job, invocation_id, lease_expires_at)
      VALUES (${job}, ${invocationId}::uuid, now() + ${leaseMs}::integer * interval '1 millisecond')
      ON CONFLICT DO NOTHING
      RETURNING id
    `);

    return rows[0]?.id ?? null;
  });
}

/**
 * Record the outcome of a run started by `acquireJobLease`.
 *
 * Throws when the run is no longer `running`. That means its lease expired and a
 * later invocation reaped it while this run was still working, so the lease is
 * shorter than the run and overlapping runs are possible. That needs to be loud.
 */
export async function finishJobRun(
  runId: string,
  status: Exclude<ScheduledJobRunStatus, "running">,
  stats: Record<string, unknown>,
  error?: string,
): Promise<void> {
  const rows = await dbAdmin.execute<{ id: string }>(sql`
    UPDATE scheduled_job_runs
    SET status = ${status}, stats = ${JSON.stringify(stats)}::jsonb, error = ${error ?? null}, finished_at = now()
    WHERE id = ${runId}::uuid AND status = 'running'
    RETURNING id
  `);

  if (rows.length === 0) {
    throw new Error(
      `finishJobRun(${runId}): run is not running. Its lease expired and was reaped before it finished, or the id is wrong.`,
    );
  }
}
