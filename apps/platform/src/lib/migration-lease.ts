import "server-only";

import { dbAdmin, type Tx } from "@playa-os/db";
import { lockOrgYearOwnership } from "@playa-os/portal-data/participation/org-lock";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { sql } from "drizzle-orm";

import { RunPrerequisiteError, SourceReadError } from "./migration-run-errors";

/**
 * The per-org import lease over `public.migration_runs` (playa-0i3qp.11.5.13). The statements here
 * are the ones `supabase/migrations/20261112153000_migration_runs.sql` documents; keep them in step.
 *
 * At most one 'running' row per org (the partial unique index `migration_runs_one_running_per_org`)
 * is the lease. A run heartbeats on a timer, each beat its own short transaction, so one long table
 * cannot make it look dead. Every write transaction of a run calls {@link fenceRun} first, so a run
 * that was expired while it stalled writes nothing when it wakes.
 */

/** A run whose heartbeat is older than this is expired by the next acquire. A chosen bound. */
export const LEASE_STALE_AFTER = "15 minutes";
/** How often a running holder heartbeats: well inside {@link LEASE_STALE_AFTER}. */
export const HEARTBEAT_EVERY_MS = 60_000;

const UNIQUE_VIOLATION = "23505";
/** Postgres lock_not_available: a `lock_timeout` expired. */
export const LOCK_NOT_AVAILABLE = "55P03";

export type RunKind = "import" | "finalize";
export type RunOutcome = "done" | "failed";
/** Counts and error codes only: never source row payloads, PII or emails. */
export type RunSummary = Record<string, number | string | boolean | null>;

/** Another run holds the org's lease (the route answers 409). */
export class LeaseHeldError extends Error {
  constructor(readonly orgId: string) {
    super("An import or finalize is already running for this organization.");
  }
}

/** This run's lease was expired by another acquirer; it must write nothing more. */
export class LeaseLostError extends Error {
  constructor(readonly runId: string) {
    super("This import's lease lapsed and another run took the organization over.");
  }
}

/** The SQLSTATE of a Postgres error, possibly wrapped by Drizzle. */
export function sqlState(err: unknown): string | undefined {
  const own = (err as { code?: unknown } | null)?.code;
  if (typeof own === "string") return own;
  const cause = (err as { cause?: { code?: unknown } } | null)?.cause?.code;
  return typeof cause === "string" ? cause : undefined;
}

/** Whether the org has a running row whose heartbeat is fresh. Read without the org lock. */
async function liveRunExists(orgId: string): Promise<boolean> {
  const rows = await dbAdmin.execute<{ id: string }>(sql`SELECT id FROM public.migration_runs
    WHERE org_id = ${orgId} AND status = 'running'
      AND heartbeat_at >= now() - ${LEASE_STALE_AFTER}::interval
    LIMIT 1`);
  return rows.length > 0;
}

/**
 * Acquire the org's lease. Returns the run id, or null when a live run holds the org.
 *
 * A fresh running row answers null before the org lock: a running import holds that lock through
 * each table write, so waiting on it could take minutes. Otherwise one transaction takes the org
 * lock, waiting at most 5 s (`lock_timeout`, a chosen bound: a request that loses the race to a
 * starting import answers busy rather than wait out a table write), expires a stale running row and inserts ours; the
 * locked recheck is what makes a stale takeover safe.
 */
export async function acquireRun(orgId: string, kind: RunKind, year: number | null, holder: string) {
  if (await liveRunExists(orgId)) return null;
  try {
    return await dbAdmin.transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL lock_timeout = '5s'`);
      await lockOrgYearOwnership(tx, orgId);
      await tx.execute(sql`UPDATE public.migration_runs SET status = 'expired', ended_at = now()
        WHERE org_id = ${orgId} AND status = 'running'
          AND heartbeat_at < now() - ${LEASE_STALE_AFTER}::interval`);
      const rows = await tx.execute<{ id: string }>(sql`INSERT INTO public.migration_runs (org_id, kind, year, holder)
        VALUES (${orgId}, ${kind}, ${year}, ${holder}) RETURNING id`);
      const id = rows[0]?.id;
      if (!id) throw new Error("migration_runs insert returned no id");
      return id;
    });
  } catch (err) {
    const state = sqlState(err);
    if (state === UNIQUE_VIOLATION || state === LOCK_NOT_AVAILABLE) return null;
    throw err;
  }
}

/**
 * Refuse the surrounding write unless the run still holds the lease. Takes the org lock first, so
 * an acquirer cannot expire the run between this check and the transaction's commit.
 */
export async function fenceRun(tx: Tx, orgId: string, runId: string): Promise<void> {
  await lockOrgYearOwnership(tx, orgId);
  const rows = await tx.execute<{ status: string }>(sql`SELECT status FROM public.migration_runs WHERE id = ${runId}`);
  if (rows[0]?.status !== "running") throw new LeaseLostError(runId);
}

/** One heartbeat. False when the run no longer holds the lease. */
export async function heartbeatRun(runId: string): Promise<boolean> {
  const rows = await dbAdmin.execute<{ id: string }>(sql`UPDATE public.migration_runs SET heartbeat_at = now()
    WHERE id = ${runId} AND status = 'running' RETURNING id`);
  return rows.length > 0;
}

/** Release: conditional on 'running', so a run expired meanwhile does not overwrite its takeover. */
export async function releaseRun(runId: string, status: RunOutcome, summary: RunSummary): Promise<void> {
  await dbAdmin.execute(sql`UPDATE public.migration_runs
    SET status = ${status}, ended_at = now(), summary = ${JSON.stringify(summary)}::jsonb
    WHERE id = ${runId} AND status = 'running'`);
}

export interface HeldRun {
  runId: string;
  /** Call first in every write transaction of the run. */
  fence(tx: Tx): Promise<void>;
  /** Aborts when a heartbeat finds the lease lost. */
  signal: AbortSignal;
}

export interface OpenRun extends HeldRun {
  /** Stop the heartbeat and release. Safe to call more than once; only the first call releases. */
  close(status: RunOutcome, summary: RunSummary): Promise<void>;
}

/** The summary for a run that threw: its error code only. */
export function failureSummary(err: unknown): RunSummary {
  if (err instanceof RunPrerequisiteError || err instanceof SourceReadError) return { error: err.reason };
  return { error: err instanceof LeaseLostError ? "lease_lost" : (sqlState(err) ?? "unexpected") };
}

/**
 * Acquire the org's lease and start its timer heartbeat. Returns null when a live run holds the org.
 * The caller must `close` it in `finally`.
 */
export async function openRun(orgId: string, kind: RunKind, year: number | null, holder: string) {
  const runId = await acquireRun(orgId, kind, year, holder);
  if (!runId) return null;

  const lost = new AbortController();
  const timer = setInterval(() => {
    heartbeatRun(runId)
      .then((held) => {
        if (!held) lost.abort(new LeaseLostError(runId));
      })
      .catch((err) => {
        // A failed beat is not a lost lease: the next beat retries, and the fence still guards writes.
        logError(err, { action: "migrationLease.heartbeat", extra: { runId, code: sqlState(err) } });
      });
  }, HEARTBEAT_EVERY_MS);

  let closed = false;
  const run: OpenRun = {
    runId,
    fence: (tx) => fenceRun(tx, orgId, runId),
    signal: lost.signal,
    close: async (status, summary) => {
      if (closed) return;
      closed = true;
      clearInterval(timer);
      // A failed release leaves the row 'running'; the next acquire expires it past the threshold.
      await releaseRun(runId, status, summary).catch((err) => {
        logError(err, { action: "migrationLease.release", extra: { runId, code: sqlState(err) } });
      });
    },
  };
  return run;
}

export interface WithRunOptions<T> {
  orgId: string;
  kind: RunKind;
  year: number | null;
  holder: string;
  /** The summary stored on release, from the run's result. */
  summarize(result: T): { status: RunOutcome; summary: RunSummary };
}

/**
 * Hold the org's lease for the duration of `work`, or throw {@link LeaseHeldError}. A thrown error
 * releases the run as 'failed' with its error code only.
 */
export async function withRun<T>(options: WithRunOptions<T>, work: (run: HeldRun) => Promise<T>): Promise<T> {
  const { orgId, kind, year, holder, summarize } = options;
  const run = await openRun(orgId, kind, year, holder);
  if (!run) throw new LeaseHeldError(orgId);
  let outcome: { status: RunOutcome; summary: RunSummary } = { status: "failed", summary: { error: "unknown" } };
  try {
    const result = await work(run);
    outcome = summarize(result);
    return result;
  } catch (err) {
    outcome = { status: "failed", summary: failureSummary(err) };
    throw err;
  } finally {
    await run.close(outcome.status, outcome.summary);
  }
}
