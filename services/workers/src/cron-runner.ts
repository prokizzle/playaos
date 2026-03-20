/**
 * Railway Cron Runner
 *
 * Runs all cron jobs on schedule using node-cron.
 * This replaces EventBridge Scheduler for Railway deployments.
 *
 * Schedule reference:
 *   - draft-cleanup:     2am UTC daily
 *   - stale-bookings:    3am UTC daily
 *   - application-audit: 4am UTC daily
 *   - token-expiry:      6am UTC daily
 *   - webhook-alerts:    every 6 hours
 */

import type { ScheduledEvent } from "aws-lambda";
import cron from "node-cron";

import {
  applicationAuditHandler,
  draftCleanupHandler,
  staleBookingsHandler,
  tokenExpiryHandler,
  webhookAlertsHandler,
} from "./cron";

function wrapHandler(_name: string, handler: (event: ScheduledEvent) => Promise<void>) {
  return async () => {
    const _start = Date.now();
    try {
      await handler({} as ScheduledEvent);
    } catch (_error) {
      // errors are logged by individual handlers
    }
  };
}

// Draft cleanup — 2am UTC daily
cron.schedule("0 2 * * *", wrapHandler("draft-cleanup", draftCleanupHandler));

// Stale bookings — 3am UTC daily
cron.schedule("0 3 * * *", wrapHandler("stale-bookings", staleBookingsHandler));

// Application audit — 4am UTC daily
cron.schedule("0 4 * * *", wrapHandler("application-audit", applicationAuditHandler));

// Token expiry — 6am UTC daily
cron.schedule("0 6 * * *", wrapHandler("token-expiry", tokenExpiryHandler));

// Webhook alerts — every 6 hours
cron.schedule("0 */6 * * *", wrapHandler("webhook-alerts", webhookAlertsHandler));
