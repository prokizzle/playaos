import { type NextRequest, NextResponse } from "next/server";

import * as Sentry from "@sentry/nextjs";

import { logError, logInfo, logWarning } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

import { skipCronEmailsInPreview, skipCronForPlayaosBackend } from "../guard";

const WINDOW_HOURS = 6;

/**
 * Failed Webhook Alert Digest Cron
 * Scans webhook_logs for recent failures and captures them to Sentry.
 * Groups failures by provider so each provider surfaces as a distinct Sentry issue.
 *
 * Vercel cron config (in vercel.json):
 * { "path": "/api/cron/webhook-alerts", "schedule": "0 *​/6 * * *" }
 */
export async function GET(request: NextRequest) {
  const skip = skipCronEmailsInPreview("cron:webhook-alerts");
  if (skip) return skip;

  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET?.trim();

  if (!cronSecret) {
    logError("CRON_SECRET not configured", { action: "cron:webhook-alerts" });
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }

  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const backendSkip = skipCronForPlayaosBackend("cron:webhook-alerts");
  if (backendSkip) return backendSkip;

  try {
    const cutoff = new Date(Date.now() - WINDOW_HOURS * 60 * 60 * 1000).toISOString();
    const admin = createServiceClient();

    type FailureRow = {
      provider: string;
      failure_count: number;
      recent_events: { event_type: string; error_message: string | null; created_at: string }[];
    };

    // RPC added in migration 00218 — cast until types are regenerated after migration is applied
    // biome-ignore lint/suspicious/noExplicitAny: RPC not yet in generated types
    const { data, error } = await (admin as any).rpc("get_webhook_failure_digest", { cutoff_ts: cutoff });

    if (error) throw error;

    const failureRows = (data ?? []) as FailureRow[];
    const failureCount = failureRows.reduce((sum, r) => sum + r.failure_count, 0);

    const digestMsg = `Webhook alert digest: ${failureCount} failures in last ${WINDOW_HOURS}h`;
    const digestCtx = { action: "cron:webhook-alerts", extra: { failureCount, window: `${WINDOW_HOURS}h` } };
    if (failureCount > 0) {
      logWarning(digestMsg, digestCtx);
    } else {
      logInfo(digestMsg, digestCtx);
    }

    if (failureCount === 0) {
      return NextResponse.json({ success: true, failures: 0, sentryCaptures: 0 });
    }

    // Capture one Sentry issue per provider so failures stay grouped
    for (const row of failureRows) {
      const events = row.recent_events ?? [];
      Sentry.captureException(
        new Error(`Webhook failures: ${row.failure_count} from ${row.provider} in last ${WINDOW_HOURS}h`),
        {
          tags: { provider: row.provider, cron: "webhook-alerts" },
          extra: {
            failure_count: row.failure_count,
            window_hours: WINDOW_HOURS,
            recent_events: events,
          },
        },
      );
    }

    return NextResponse.json({
      success: true,
      failures: failureCount,
      providers: Object.fromEntries(failureRows.map((r) => [r.provider, r.failure_count])),
      sentryCaptures: failureRows.length,
    });
  } catch (error) {
    Sentry.captureException(error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unknown error" }, { status: 500 });
  }
}
