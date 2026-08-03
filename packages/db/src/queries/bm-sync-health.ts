import { and, count, desc, eq } from "drizzle-orm";

import {
  type BmResource,
  type BmSyncHealthState,
  type BmSyncResourceHealth,
  type BmSyncRunSnapshot,
  classifyBmSyncResource,
  rollupBmSyncHealth,
} from "../bm-sync-health";
import { dbAdmin } from "../client";
import { bmArt, bmCamps, bmEvents, bmSyncRuns } from "../schema/schema";

const RESOURCES: BmResource[] = ["camp", "art", "event"];

const TABLE_FOR: Record<BmResource, typeof bmCamps | typeof bmArt | typeof bmEvents> = {
  camp: bmCamps,
  art: bmArt,
  event: bmEvents,
};

export interface BmSyncHealthReport {
  year: number;
  status: "ok" | "degraded";
  unhealthy: BmResource[];
  resources: Record<BmResource, BmSyncResourceHealth>;
  checkedAt: string;
}

function toSnapshot(row: {
  status: string;
  rowsUpserted: number | null;
  httpStatus: number | null;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}): BmSyncRunSnapshot {
  return {
    status: row.status,
    rowsUpserted: row.rowsUpserted,
    httpStatus: row.httpStatus,
    error: row.error,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
  };
}

async function latestRun(resource: BmResource, year: number): Promise<BmSyncRunSnapshot | null> {
  const rows = await dbAdmin
    .select({
      status: bmSyncRuns.status,
      rowsUpserted: bmSyncRuns.rowsUpserted,
      httpStatus: bmSyncRuns.httpStatus,
      error: bmSyncRuns.error,
      startedAt: bmSyncRuns.startedAt,
      finishedAt: bmSyncRuns.finishedAt,
    })
    .from(bmSyncRuns)
    .where(and(eq(bmSyncRuns.resource, resource), eq(bmSyncRuns.year, year)))
    .orderBy(desc(bmSyncRuns.startedAt))
    .limit(1);
  const row = rows[0];
  return row ? toSnapshot(row) : null;
}

async function lastSuccess(resource: BmResource, year: number): Promise<BmSyncRunSnapshot | null> {
  const rows = await dbAdmin
    .select({
      status: bmSyncRuns.status,
      rowsUpserted: bmSyncRuns.rowsUpserted,
      httpStatus: bmSyncRuns.httpStatus,
      error: bmSyncRuns.error,
      startedAt: bmSyncRuns.startedAt,
      finishedAt: bmSyncRuns.finishedAt,
    })
    .from(bmSyncRuns)
    .where(and(eq(bmSyncRuns.resource, resource), eq(bmSyncRuns.year, year), eq(bmSyncRuns.status, "success")))
    .orderBy(desc(bmSyncRuns.startedAt))
    .limit(1);
  const row = rows[0];
  return row ? toSnapshot(row) : null;
}

async function tableRowCount(resource: BmResource, year: number): Promise<number> {
  const table = TABLE_FOR[resource];
  const rows = await dbAdmin.select({ n: count() }).from(table).where(eq(table.year, year));
  return Number(rows[0]?.n ?? 0);
}

/**
 * Build the PLA-993 health report for a year (defaults to calendar year).
 * Uses dbAdmin — bm_sync_runs is intentionally not anon-readable (ADR-063).
 */
export async function getBmSyncHealthReport(year?: number): Promise<BmSyncHealthReport> {
  const y = year ?? new Date().getFullYear();
  const now = new Date();
  const resources = {} as Record<BmResource, BmSyncResourceHealth>;

  for (const resource of RESOURCES) {
    const [latest, success, rows] = await Promise.all([
      latestRun(resource, y),
      lastSuccess(resource, y),
      tableRowCount(resource, y),
    ]);
    resources[resource] = classifyBmSyncResource({
      latestRun: latest,
      lastSuccess: success,
      tableRowCount: rows,
      now,
    });
  }

  const rollup = rollupBmSyncHealth(resources);
  return {
    year: y,
    status: rollup.status,
    unhealthy: rollup.unhealthy,
    resources,
    checkedAt: now.toISOString(),
  };
}

/** States that should fire the cron WARNING / Sentry path. */
export function isAlertableBmSyncState(state: BmSyncHealthState): boolean {
  return state === "never_configured" || state === "sync_failing" || state === "stale" || state === "never_run";
}
