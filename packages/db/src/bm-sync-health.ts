/**
 * Burning Man ingest health classification (PLA-993).
 *
 * Distinguishes the three failure modes that used to collapse into "empty list":
 * - `never_configured` — BURNING_MAN_API_KEY missing (sync recorded that error)
 * - `sync_failing` — upstream/network/schema/other failure
 * - `no_upstream_data` — sync succeeded but BM returned zero rows
 *
 * Plus operational states for a healthy mirror:
 * - `ok` — recent successful sync with rows
 * - `stale` — last success older than the hourly-cadence threshold
 * - `never_run` — no bm_sync_runs rows for this resource+year yet
 */

export type BmResource = "camp" | "art" | "event";

/** States distinguishable from outside (PLA-993). */
export type BmSyncHealthState = "ok" | "stale" | "never_configured" | "sync_failing" | "no_upstream_data" | "never_run";

/** Hourly enqueue; alert after a few missed hours. */
export const BM_SYNC_STALE_AFTER_MS = 3 * 60 * 60 * 1000;

export const BM_SYNC_MISSING_KEY_ERROR = "BURNING_MAN_API_KEY is not set";

export interface BmSyncRunSnapshot {
  status: "running" | "success" | "failed" | string;
  rowsUpserted: number | null;
  httpStatus: number | null;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface ClassifyBmSyncInput {
  latestRun: BmSyncRunSnapshot | null;
  /** Most recent successful run for this resource+year, if any. */
  lastSuccess: BmSyncRunSnapshot | null;
  /** Live row count in bm_camps / bm_art / bm_events for the year. */
  tableRowCount: number;
  now?: Date;
  staleAfterMs?: number;
}

export interface BmSyncResourceHealth {
  state: BmSyncHealthState;
  lastSuccessfulSyncAt: string | null;
  lastFinishedAt: string | null;
  lastError: string | null;
  lastHttpStatus: number | null;
  rowsUpserted: number | null;
  tableRowCount: number;
  stale: boolean;
}

function isMissingKeyError(error: string | null | undefined): boolean {
  return typeof error === "string" && error.includes(BM_SYNC_MISSING_KEY_ERROR);
}

function ageMs(iso: string | null | undefined, now: Date): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return now.getTime() - t;
}

/**
 * Classify one resource-year from sync-run history + live table count.
 * Pure — no I/O — so the three PLA-993 states can be unit-tested by fixture.
 */
export function classifyBmSyncResource(input: ClassifyBmSyncInput): BmSyncResourceHealth {
  const now = input.now ?? new Date();
  const staleAfterMs = input.staleAfterMs ?? BM_SYNC_STALE_AFTER_MS;
  const { latestRun, lastSuccess, tableRowCount } = input;

  const lastSuccessfulSyncAt = lastSuccess?.finishedAt ?? lastSuccess?.startedAt ?? null;
  const successAge = ageMs(lastSuccessfulSyncAt, now);
  const stale = successAge !== null && successAge > staleAfterMs;

  const base = {
    lastSuccessfulSyncAt,
    lastFinishedAt: latestRun?.finishedAt ?? null,
    lastError: latestRun?.error ?? null,
    lastHttpStatus: latestRun?.httpStatus ?? null,
    rowsUpserted: latestRun?.rowsUpserted ?? lastSuccess?.rowsUpserted ?? null,
    tableRowCount,
    stale,
  };

  if (!latestRun) {
    return { ...base, state: "never_run", stale: false };
  }

  if (latestRun.status === "failed" && isMissingKeyError(latestRun.error)) {
    return { ...base, state: "never_configured", stale: false };
  }

  if (latestRun.status === "failed") {
    return { ...base, state: "sync_failing", stale: false };
  }

  // Prefer lastSuccess for "did upstream have data" — a mid-flight `running`
  // row shouldn't flip us to sync_failing.
  const successRows = lastSuccess?.rowsUpserted;
  const upstreamReturnedNothing = lastSuccess && (successRows === 0 || successRows == null);

  // `no_upstream_data` is the benign "Burning Man hasn't published yet" state, and
  // it is deliberately not in UNHEALTHY. That is only true while we are also
  // holding nothing. Once the mirror has rows, a zero-row sync stops being benign:
  // we are serving data that is aging with nothing replacing it, which is a
  // staleness problem. Gating on tableRowCount rather than rows_upserted is the
  // difference between "nothing to show yet" and "showing something old forever".
  if (upstreamReturnedNothing && tableRowCount === 0) {
    return {
      ...base,
      state: "no_upstream_data",
      rowsUpserted: successRows ?? 0,
      stale: false,
    };
  }

  if (lastSuccess && stale) {
    return { ...base, state: "stale" };
  }

  if (lastSuccess) {
    return { ...base, state: "ok", stale: false };
  }

  // Latest is running/success but we somehow have no lastSuccess snapshot.
  if (latestRun.status === "running") {
    return { ...base, state: "never_run", stale: false };
  }

  return { ...base, state: "sync_failing", stale: false };
}

const UNHEALTHY: ReadonlySet<BmSyncHealthState> = new Set(["never_configured", "sync_failing", "stale", "never_run"]);

/** Overall rollup: worst of the three resources. `no_upstream_data` is not a fault. */
export function rollupBmSyncHealth(resources: Record<BmResource, BmSyncResourceHealth>): {
  status: "ok" | "degraded";
  unhealthy: BmResource[];
} {
  const unhealthy = (Object.keys(resources) as BmResource[]).filter((r) => UNHEALTHY.has(resources[r].state));
  return { status: unhealthy.length === 0 ? "ok" : "degraded", unhealthy };
}
