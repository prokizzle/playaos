import type { ScheduledEvent } from "aws-lambda";
import { sql } from "drizzle-orm";

import { getDb } from "../lib/db";

const WINDOW_HOURS = 6;

/**
 * Failed Webhook Alert Digest
 *
 * Scans webhook_logs for recent failures and builds a per-provider summary
 * so a digest / admin alert can be wired in later (see TODO below — the
 * summary is currently computed but not emitted).
 *
 * Schedule: every 6 hours
 */
export const handler = async (_event: ScheduledEvent): Promise<void> => {
  const _start = Date.now();
  const db = getDb();
  const cutoff = new Date(Date.now() - WINDOW_HOURS * 60 * 60 * 1000).toISOString();

  type FailureRow = {
    provider: string;
    failure_count: number;
    recent_events: { event_type: string; error_message: string | null; created_at: string }[];
  };

  // postgres-js `execute()` returns the row list directly as an array.
  const failureRows = await db.execute<FailureRow>(sql`
    SELECT
      COALESCE(provider, 'unknown') AS provider,
      COUNT(*)::int AS failure_count,
      (
        SELECT json_agg(sub ORDER BY sub.created_at DESC)
        FROM (
          SELECT event_type, error_message, created_at
          FROM webhook_logs w2
          WHERE w2.provider IS NOT DISTINCT FROM webhook_logs.provider
            AND w2.processing_status = 'failed'
            AND w2.created_at >= ${cutoff}
          ORDER BY w2.created_at DESC
          LIMIT 5
        ) sub
      ) AS recent_events
    FROM webhook_logs
    WHERE processing_status = 'failed'
      AND created_at >= ${cutoff}
    GROUP BY provider
    ORDER BY failure_count DESC
  `);

  const failureCount = failureRows.reduce((sum: number, r: FailureRow) => sum + r.failure_count, 0);
  const _providers = Object.fromEntries(failureRows.map((r: FailureRow) => [r.provider, r.failure_count]));

  if (failureCount > 0) {
    // TODO: alert admins of webhook failures
  } else {
    // all webhooks healthy
  }
};
