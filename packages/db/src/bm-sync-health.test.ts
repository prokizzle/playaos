import { describe, expect, it } from "vitest";

import {
  BM_SYNC_MISSING_KEY_ERROR,
  BM_SYNC_STALE_AFTER_MS,
  type BmSyncRunSnapshot,
  classifyBmSyncResource,
  rollupBmSyncHealth,
} from "./bm-sync-health";

const NOW = new Date("2026-08-03T12:00:00.000Z");

function run(partial: Partial<BmSyncRunSnapshot> & Pick<BmSyncRunSnapshot, "status">): BmSyncRunSnapshot {
  return {
    rowsUpserted: null,
    httpStatus: null,
    error: null,
    startedAt: "2026-08-03T11:00:00.000Z",
    finishedAt: "2026-08-03T11:00:05.000Z",
    ...partial,
  };
}

describe("classifyBmSyncResource", () => {
  it("reports never_configured when the latest failure is a missing API key", () => {
    const latest = run({
      status: "failed",
      error: BM_SYNC_MISSING_KEY_ERROR,
    });
    const health = classifyBmSyncResource({
      latestRun: latest,
      lastSuccess: null,
      tableRowCount: 0,
      now: NOW,
    });
    expect(health.state).toBe("never_configured");
    expect(health.lastError).toContain("BURNING_MAN_API_KEY");
  });

  it("reports sync_failing for a bad-host / upstream error", () => {
    const latest = run({
      status: "failed",
      httpStatus: 0,
      error: "BM API /camp returned 502: bad gateway",
    });
    const health = classifyBmSyncResource({
      latestRun: latest,
      lastSuccess: null,
      tableRowCount: 0,
      now: NOW,
    });
    expect(health.state).toBe("sync_failing");
    expect(health.lastHttpStatus).toBe(0);
  });

  it("reports no_upstream_data when a successful sync upserted zero rows", () => {
    const success = run({ status: "success", rowsUpserted: 0, httpStatus: 200 });
    const health = classifyBmSyncResource({
      latestRun: success,
      lastSuccess: success,
      tableRowCount: 0,
      now: NOW,
    });
    expect(health.state).toBe("no_upstream_data");
    expect(health.rowsUpserted).toBe(0);
  });

  it("still reports stale when upstream returns nothing but the mirror holds rows", () => {
    // The benign reading of a zero-row sync is "Burning Man hasn't published yet",
    // and no_upstream_data is deliberately outside UNHEALTHY. That only holds while
    // we are also serving nothing. Once the mirror has rows, a zero-row sync means
    // the data we serve is aging with nothing replacing it — which is exactly the
    // silent failure this health check exists to surface.
    const aged = run({
      status: "success",
      rowsUpserted: 0,
      httpStatus: 200,
      finishedAt: new Date(NOW.getTime() - 10 * 60 * 60 * 1000).toISOString(),
    });
    const health = classifyBmSyncResource({
      latestRun: aged,
      lastSuccess: aged,
      tableRowCount: 1200,
      now: NOW,
    });
    expect(health.state).toBe("stale");
    expect(health.stale).toBe(true);
  });

  it("reports ok for a fresh successful sync with rows", () => {
    const success = run({ status: "success", rowsUpserted: 42, httpStatus: 200 });
    const health = classifyBmSyncResource({
      latestRun: success,
      lastSuccess: success,
      tableRowCount: 42,
      now: NOW,
    });
    expect(health.state).toBe("ok");
    expect(health.stale).toBe(false);
  });

  it("reports stale when the last success is older than the threshold", () => {
    const old = run({
      status: "success",
      rowsUpserted: 10,
      httpStatus: 200,
      startedAt: "2026-08-03T08:00:00.000Z",
      finishedAt: "2026-08-03T08:00:05.000Z",
    });
    const health = classifyBmSyncResource({
      latestRun: old,
      lastSuccess: old,
      tableRowCount: 10,
      now: NOW,
      staleAfterMs: BM_SYNC_STALE_AFTER_MS,
    });
    // 4 hours old > 3h threshold
    expect(health.state).toBe("stale");
    expect(health.stale).toBe(true);
  });

  it("reports never_run when there is no sync history", () => {
    const health = classifyBmSyncResource({
      latestRun: null,
      lastSuccess: null,
      tableRowCount: 0,
      now: NOW,
    });
    expect(health.state).toBe("never_run");
  });

  it("keeps never_configured distinct from sync_failing and no_upstream_data", () => {
    const states = [
      classifyBmSyncResource({
        latestRun: run({ status: "failed", error: BM_SYNC_MISSING_KEY_ERROR }),
        lastSuccess: null,
        tableRowCount: 0,
        now: NOW,
      }).state,
      classifyBmSyncResource({
        latestRun: run({ status: "failed", error: "timeout", httpStatus: 504 }),
        lastSuccess: null,
        tableRowCount: 0,
        now: NOW,
      }).state,
      classifyBmSyncResource({
        latestRun: run({ status: "success", rowsUpserted: 0 }),
        lastSuccess: run({ status: "success", rowsUpserted: 0 }),
        tableRowCount: 0,
        now: NOW,
      }).state,
    ];
    expect(new Set(states).size).toBe(3);
    expect(states).toEqual(["never_configured", "sync_failing", "no_upstream_data"]);
  });
});

describe("rollupBmSyncHealth", () => {
  it("treats no_upstream_data as ok overall (sparse year is not a fault)", () => {
    const empty = classifyBmSyncResource({
      latestRun: run({ status: "success", rowsUpserted: 0 }),
      lastSuccess: run({ status: "success", rowsUpserted: 0 }),
      tableRowCount: 0,
      now: NOW,
    });
    const ok = classifyBmSyncResource({
      latestRun: run({ status: "success", rowsUpserted: 5 }),
      lastSuccess: run({ status: "success", rowsUpserted: 5 }),
      tableRowCount: 5,
      now: NOW,
    });
    expect(
      rollupBmSyncHealth({
        camp: ok,
        art: empty,
        event: ok,
      }).status,
    ).toBe("ok");
  });

  it("degrades when any resource is never_configured or sync_failing", () => {
    const ok = classifyBmSyncResource({
      latestRun: run({ status: "success", rowsUpserted: 5 }),
      lastSuccess: run({ status: "success", rowsUpserted: 5 }),
      tableRowCount: 5,
      now: NOW,
    });
    const bad = classifyBmSyncResource({
      latestRun: run({ status: "failed", error: BM_SYNC_MISSING_KEY_ERROR }),
      lastSuccess: null,
      tableRowCount: 0,
      now: NOW,
    });
    const rollup = rollupBmSyncHealth({ camp: ok, art: bad, event: ok });
    expect(rollup.status).toBe("degraded");
    expect(rollup.unhealthy).toEqual(["art"]);
  });
});
