/**
 * Run ledger for Node scheduled jobs (PLA-1185, ADR-089), backed by
 * @prokizzle/pg-cron-http-jobs (ADR-140).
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

import { acquireJobLease as acquire, finishJobRun as finish, type QueryFn } from "@prokizzle/pg-cron-http-jobs";
import type { Sql } from "postgres";

import { dbAdmin } from "./client";

export type ScheduledJobRunStatus = "running" | "success" | "partial" | "failed";

const LEDGER = { table: "public.scheduled_job_runs" };

/**
 * The library's statements, run on the privileged postgres.js client behind `dbAdmin`.
 * drizzle() exposes that client as `$client`; `dbAdmin`'s declared type leaves it out.
 */
const query: QueryFn = (text, params) =>
  (dbAdmin as unknown as { $client: Sql }).$client.unsafe(text, params as never[]);

/**
 * Start a run of `job`. Returns the run id, or `null` when another run of the same
 * job holds an unexpired lease.
 *
 * `leaseMs` must be longer than a live run can last: the route's `maxDuration` plus
 * the pg_net timeout. A lease that expires under a live run lets the next
 * invocation reap it and start a second, overlapping run.
 *
 * Expired leases are reaped first. A killed function never finishes its row, and
 * without the reap that `running` row would block the job forever. The reaped row
 * becomes `failed` with error `lease_expired`, which the alerts report as `run_failed`.
 */
export function acquireJobLease(job: string, invocationId: string, leaseMs: number): Promise<string | null> {
  return acquire(query, job, invocationId, leaseMs, LEDGER);
}

/**
 * Record the outcome of a run started by `acquireJobLease`.
 *
 * Throws when the run is no longer `running`. That means its lease expired and a
 * later invocation reaped it while this run was still working, so the lease is
 * shorter than the run and overlapping runs are possible. That needs to be loud.
 */
export function finishJobRun(
  runId: string,
  status: Exclude<ScheduledJobRunStatus, "running">,
  stats: Record<string, unknown>,
  error?: string,
): Promise<void> {
  return finish(query, runId, status, stats, error, LEDGER);
}
