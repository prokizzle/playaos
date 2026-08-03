import { getBmSyncHealthReport, isAlertableBmSyncState } from "@playa-os/db";
import { Hono } from "hono";

import { checkDbConnection } from "../lib/db";
import { logger } from "../lib/logger";
import { addBreadcrumb, captureException } from "../lib/sentry";

const VERSION = process.env.APP_VERSION ?? "0.1.0";

const status = new Hono();

status.get("/", async (c) => {
  const dbHealthy = await checkDbConnection();

  const statusCode = dbHealthy ? 200 : 503;

  return c.json(
    {
      status: dbHealthy ? "ok" : "degraded",
      timestamp: new Date().toISOString(),
      service: "playa-os-api",
      version: VERSION,
      environment: process.env.NODE_ENV ?? "development",
      checks: {
        database: dbHealthy ? "connected" : "unreachable",
      },
    },
    statusCode as 200 | 503,
  );
});

/**
 * GET /status/bm-sync — Burning Man ingest health (PLA-993).
 *
 * Reads bm_sync_runs (service role) and reports per resource-year state so
 * never_configured / sync_failing / no_upstream_data are distinguishable from
 * the outside. Emits structured warn logs + Sentry breadcrumbs when degraded.
 */
status.get("/bm-sync", async (c) => {
  const yearParam = c.req.query("year");
  const year = yearParam ? Number(yearParam) : undefined;
  if (yearParam !== undefined && (!Number.isInteger(year) || (year ?? 0) < 2000)) {
    return c.json({ error: "Invalid year", code: "INVALID_YEAR" }, 400);
  }

  try {
    const report = await getBmSyncHealthReport(year);

    for (const [resource, health] of Object.entries(report.resources)) {
      if (!isAlertableBmSyncState(health.state)) continue;
      addBreadcrumb({
        category: "bm-ingest",
        message: `bm sync ${resource}: ${health.state}`,
        level: "warning",
        data: {
          area: "bm-ingest",
          resource,
          year: report.year,
          state: health.state,
          lastError: health.lastError,
          lastSuccessfulSyncAt: health.lastSuccessfulSyncAt,
        },
      });
      logger.warn({
        level: "warn",
        event: "bm_sync_health",
        area: "bm-ingest",
        resource,
        year: report.year,
        state: health.state,
        lastError: health.lastError,
        lastSuccessfulSyncAt: health.lastSuccessfulSyncAt,
        tableRowCount: health.tableRowCount,
      });
    }

    // Deliberately no captureException for a degraded report. This endpoint is
    // built to be polled, so synthesising an exception per request would turn one
    // ongoing condition into a stream of Sentry issues that each look like a new
    // failure. The convention here is that captureException is for *unknown*
    // errors; "degraded" is the answer the caller asked for. Alerting comes from
    // the per-resource warn logs above and the hourly cron_bm_sync_alerts warnings
    // — both of which fire whether or not anyone polls this route. A genuine
    // failure to evaluate health still reports, in the catch below.

    const statusCode = report.status === "ok" ? 200 : 503;
    return c.json(report, statusCode as 200 | 503);
  } catch (err) {
    captureException(err, { path: "/status/bm-sync" }, { area: "bm-ingest" });
    logger.error({
      level: "error",
      event: "bm_sync_health_failed",
      area: "bm-ingest",
      error: err instanceof Error ? err.message : String(err),
    });
    return c.json(
      {
        status: "degraded",
        error: "Failed to evaluate bm sync health",
        checkedAt: new Date().toISOString(),
      },
      503,
    );
  }
});

export { status };
