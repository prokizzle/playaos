import { type NextRequest, NextResponse } from "next/server";

import { sql } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { logError, logInfo, logWarning } from "@/lib/errors/logger";

const WINDOW_HOURS = 6;

/**
 * Failed Webhook Alert Digest Cron
 * Scans webhook_logs for recent failures. Logs for monitoring; email
 * notifications are handled by a third-party service.
 *
 * Vercel cron config (in vercel.json):
 * { "path": "/api/cron/webhook-alerts", "schedule": "0 */6 * * *" }
 */
export async function GET(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;

  if (!cronSecret) {
    logError("CRON_SECRET not configured", { action: "cron:webhook-alerts" });
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }

  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const cutoff = new Date(Date.now() - WINDOW_HOURS * 60 * 60 * 1000).toISOString();

    type FailureRow = {
      provider: string;
      failure_count: number;
      recent_events: { event_type: string; error_message: string | null; created_at: string }[];
    };

    const failureRows = [
      ...(await db.execute<FailureRow>(sql`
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
    `)),
    ];

    const failureCount = failureRows.reduce((sum, r) => sum + r.failure_count, 0);

    const digestMsg = `Webhook alert digest: ${failureCount} failures in last ${WINDOW_HOURS}h`;
    const digestCtx = { action: "cron:webhook-alerts", extra: { failureCount, window: `${WINDOW_HOURS}h` } };
    if (failureCount > 0) {
      logWarning(digestMsg, digestCtx);
    } else {
      logInfo(digestMsg, digestCtx);
    }

    return NextResponse.json({
      success: true,
      failures: failureCount,
      providers: Object.fromEntries(failureRows.map((r) => [r.provider, r.failure_count])),
    });
  } catch (error) {
    logError(error, { action: "cron:webhook-alerts" });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unknown error" }, { status: 500 });
  }
}
