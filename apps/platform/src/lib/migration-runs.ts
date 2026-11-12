import "server-only";

import { dbAdmin } from "@playa-os/db";
import { lockOrgYearOwnership } from "@playa-os/portal-data/participation/org-lock";
import { sql } from "drizzle-orm";

import { LOCK_NOT_AVAILABLE, type RunKind, type RunSummary, sqlState } from "./migration-lease";
import { CLEAR_STUCK_AFTER } from "./migration-run-stuck";

/**
 * The org's run history and the operator's "Clear stuck import" (playa-0i3qp.11.5.13 PR 2b), over
 * `public.migration_runs`. The lease itself lives in `migration-lease.ts`.
 */

/** How many runs the history shows, newest first. */
export const RUN_HISTORY_LIMIT = 20;

export type RunStatus = "running" | "done" | "failed" | "expired";

export interface RunHistoryRow {
  id: string;
  kind: RunKind;
  year: number | null;
  holder: string;
  status: RunStatus;
  startedAt: string;
  heartbeatAt: string;
  endedAt: string | null;
  summary: RunSummary | null;
}

/** The history and the server's clock when it was read, against which a row is stuck (`isStuckAt`). */
export interface RunHistory {
  runs: RunHistoryRow[];
  now: string;
}

// A type alias, not an interface: `execute<T>` requires T to satisfy Record<string, unknown>.
type RunRecord = {
  id: string;
  kind: RunKind;
  year: number | null;
  holder: string;
  status: RunStatus;
  started_at: string | Date;
  heartbeat_at: string | Date;
  ended_at: string | Date | null;
  summary: RunSummary | null;
};

const iso = (value: string | Date): string => new Date(value).toISOString();

/** The org's most recent runs, newest first, with the server's clock as it read them. */
export async function listRuns(orgId: string): Promise<RunHistory> {
  const rows = await dbAdmin.execute<RunRecord & { server_now: string | Date }>(sql`SELECT id, kind, year,
      holder, status, started_at, heartbeat_at, ended_at, summary, now() AS server_now
    FROM public.migration_runs WHERE org_id = ${orgId}
    ORDER BY started_at DESC LIMIT ${RUN_HISTORY_LIMIT}`);
  // An org with no runs returns no row to carry the clock, so read it on its own.
  const clock = rows[0]?.server_now ?? (await dbAdmin.execute<{ now: string | Date }>(sql`SELECT now()`))[0]?.now;
  return {
    now: iso(clock ?? new Date()),
    runs: rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      year: r.year,
      holder: r.holder,
      status: r.status,
      startedAt: iso(r.started_at),
      heartbeatAt: iso(r.heartbeat_at),
      endedAt: r.ended_at ? iso(r.ended_at) : null,
      summary: r.summary,
    })),
  };
}

export type ClearOutcome = "cleared" | "not_stuck" | "not_running" | "busy";

/**
 * Expire one stuck run of the org and record who cleared it and when. Under the org lock, like an
 * acquire, and conditional on the row still being running and stale, so a run that beat meanwhile
 * is left alone. The cleared run's fence then refuses its writes, and its next beat aborts it.
 *
 * A live import holds the org lock through each table write, so the wait for it is bounded as in
 * `acquireRun` (5 s `lock_timeout`): past it the outcome is `busy` and the connection is released.
 */
export async function clearStuckRun(orgId: string, runId: string, clearedBy: string): Promise<ClearOutcome> {
  try {
    return await clearUnderOrgLock(orgId, runId, clearedBy);
  } catch (err) {
    if (sqlState(err) === LOCK_NOT_AVAILABLE) return "busy";
    throw err;
  }
}

function clearUnderOrgLock(orgId: string, runId: string, clearedBy: string): Promise<ClearOutcome> {
  return dbAdmin.transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL lock_timeout = '5s'`);
    await lockOrgYearOwnership(tx, orgId);
    const cleared = await tx.execute<{ id: string }>(sql`UPDATE public.migration_runs
      SET status = 'expired', ended_at = now(),
        summary = coalesce(summary, '{}'::jsonb)
          || jsonb_build_object('cleared_by', ${clearedBy}::text, 'cleared_at', now())
      WHERE id = ${runId} AND org_id = ${orgId} AND status = 'running'
        AND heartbeat_at < now() - ${CLEAR_STUCK_AFTER}::interval
      RETURNING id`);
    if (cleared.length > 0) return "cleared";
    const current = await tx.execute<{ status: string }>(
      sql`SELECT status FROM public.migration_runs WHERE id = ${runId} AND org_id = ${orgId}`,
    );
    return current[0]?.status === "running" ? "not_stuck" : "not_running";
  });
}
