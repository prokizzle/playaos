import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  getBmSyncHealthReport,
  isAlertableBmSyncState,
  checkDbConnection,
  addBreadcrumb,
  captureException,
  loggerWarn,
  loggerError,
} = vi.hoisted(() => ({
  getBmSyncHealthReport: vi.fn(),
  isAlertableBmSyncState: vi.fn(),
  checkDbConnection: vi.fn(),
  addBreadcrumb: vi.fn(),
  captureException: vi.fn(),
  loggerWarn: vi.fn(),
  loggerError: vi.fn(),
}));

vi.mock("@playa-os/db", () => ({
  getBmSyncHealthReport,
  isAlertableBmSyncState,
}));

vi.mock("../lib/db", () => ({
  checkDbConnection,
}));

vi.mock("../lib/sentry", () => ({
  addBreadcrumb,
  captureException,
}));

vi.mock("../lib/logger", () => ({
  logger: {
    info: vi.fn(),
    warn: (...args: unknown[]) => loggerWarn(...args),
    error: (...args: unknown[]) => loggerError(...args),
  },
}));

import { status } from "./status";

const okResource = {
  state: "ok" as const,
  lastSuccessfulSyncAt: "2026-08-03T11:00:00.000Z",
  lastFinishedAt: "2026-08-03T11:00:05.000Z",
  lastError: null,
  lastHttpStatus: 200,
  rowsUpserted: 10,
  tableRowCount: 10,
  stale: false,
};

describe("GET /status/bm-sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isAlertableBmSyncState.mockImplementation(
      (state: string) =>
        state === "never_configured" || state === "sync_failing" || state === "stale" || state === "never_run",
    );
  });

  it("returns 200 with per-resource states when healthy", async () => {
    getBmSyncHealthReport.mockResolvedValue({
      year: 2026,
      status: "ok",
      unhealthy: [],
      resources: { camp: okResource, art: okResource, event: okResource },
      checkedAt: "2026-08-03T12:00:00.000Z",
    });

    const res = await status.request("/bm-sync");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("ok");
    expect(body.resources.camp.state).toBe("ok");
    expect(captureException).not.toHaveBeenCalled();
  });

  it("returns 503 and breadcrumbs never_configured distinctly", async () => {
    const neverConfigured = {
      ...okResource,
      state: "never_configured" as const,
      lastError: "BURNING_MAN_API_KEY is not set",
      rowsUpserted: null,
      tableRowCount: 0,
    };
    getBmSyncHealthReport.mockResolvedValue({
      year: 2026,
      status: "degraded",
      unhealthy: ["camp", "art", "event"],
      resources: {
        camp: neverConfigured,
        art: neverConfigured,
        event: neverConfigured,
      },
      checkedAt: "2026-08-03T12:00:00.000Z",
    });

    const res = await status.request("/bm-sync");
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.resources.camp.state).toBe("never_configured");
    expect(addBreadcrumb).toHaveBeenCalledWith(
      expect.objectContaining({
        category: "bm-ingest",
        data: expect.objectContaining({ area: "bm-ingest", state: "never_configured" }),
      }),
    );
    expect(loggerWarn).toHaveBeenCalledWith(
      expect.objectContaining({ event: "bm_sync_health", state: "never_configured" }),
    );
    // A degraded report is the answer this endpoint exists to give, not an
    // unknown error. Synthesising an exception per request would turn one ongoing
    // condition into a stream of Sentry issues on every poll; the warn log and
    // breadcrumb asserted above, plus the hourly cron warnings, carry the signal.
    expect(captureException).not.toHaveBeenCalled();
  });

  it("keeps sync_failing and no_upstream_data distinguishable in the JSON body", async () => {
    getBmSyncHealthReport.mockResolvedValue({
      year: 2015,
      status: "degraded",
      unhealthy: ["camp"],
      resources: {
        camp: {
          ...okResource,
          state: "sync_failing",
          lastError: "BM API /camp returned 502",
          tableRowCount: 0,
        },
        art: {
          ...okResource,
          state: "no_upstream_data",
          rowsUpserted: 0,
          tableRowCount: 0,
          stale: false,
        },
        event: {
          ...okResource,
          state: "no_upstream_data",
          rowsUpserted: 0,
          tableRowCount: 0,
          stale: false,
        },
      },
      checkedAt: "2026-08-03T12:00:00.000Z",
    });

    const res = await status.request("/bm-sync?year=2015");
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.resources.camp.state).toBe("sync_failing");
    expect(body.resources.art.state).toBe("no_upstream_data");
    expect(getBmSyncHealthReport).toHaveBeenCalledWith(2015);
  });

  it("rejects a non-integer year", async () => {
    const res = await status.request("/bm-sync?year=nope");
    expect(res.status).toBe(400);
    expect(getBmSyncHealthReport).not.toHaveBeenCalled();
  });
});
