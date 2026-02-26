import { type NextRequest, NextResponse } from "next/server";

import { sql } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { sendEmail } from "@/lib/email/client";
import { BroadcastEmail } from "@/lib/email/templates/broadcast";
import { logError, logInfo, logWarning } from "@/lib/errors/logger";

import { skipCronEmailsInPreview } from "../guard";

const WINDOW_HOURS = 6;

/**
 * Failed Webhook Alert Digest Cron
 * Scans webhook_logs for recent failures and sends an admin digest email.
 * Groups failures by provider for a clean summary.
 *
 * Vercel cron config (in vercel.json):
 * { "path": "/api/cron/webhook-alerts", "schedule": "0 *​/6 * * *" }
 */
export async function GET(request: NextRequest) {
  const skip = skipCronEmailsInPreview("cron:webhook-alerts");
  if (skip) return skip;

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

    // Single query: aggregate failures by provider + get recent examples via lateral join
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

    // Log for trend monitoring
    const digestMsg = `Webhook alert digest: ${failureCount} failures in last ${WINDOW_HOURS}h`;
    const digestCtx = { action: "cron:webhook-alerts", extra: { failureCount, window: `${WINDOW_HOURS}h` } };
    if (failureCount > 0) {
      logWarning(digestMsg, digestCtx);
    } else {
      logInfo(digestMsg, digestCtx);
    }

    if (failureCount === 0) {
      return NextResponse.json({ success: true, failures: 0, emailSent: false });
    }

    // Build digest email body from pre-aggregated data
    const lines: string[] = [`Found ${failureCount} failed webhook(s) in the last ${WINDOW_HOURS} hours.`, ""];

    for (const row of failureRows) {
      lines.push(`### ${row.provider} (${row.failure_count} failure${row.failure_count > 1 ? "s" : ""})`);
      const events = row.recent_events ?? [];
      for (const f of events) {
        const time = f.created_at
          ? new Date(f.created_at).toLocaleString("en-US", { timeZone: "UTC", timeStyle: "short" })
          : "unknown";
        lines.push(`- [${time} UTC] ${f.event_type}: ${f.error_message ?? "No error message"}`);
      }
      if (row.failure_count > 5) {
        lines.push(`- ... and ${row.failure_count - 5} more`);
      }
      lines.push("");
    }

    lines.push("Review webhook logs in the admin panel: /admin/audit");

    const body = lines.join("\n");

    // Fetch admin emails
    type AdminRow = { first_name: string | null; email: string };
    const admins = [
      ...(await db.execute<AdminRow>(sql`
      SELECT first_name, email FROM profiles
      WHERE role IN ('admin', 'super_admin') AND email IS NOT NULL
    `)),
    ];

    let emailSent = false;
    if (admins.length > 0) {
      const results = await Promise.allSettled(
        admins.map((admin) =>
          sendEmail({
            to: admin.email,
            subject: `Webhook Alert: ${failureCount} failure${failureCount > 1 ? "s" : ""} in last ${WINDOW_HOURS}h`,
            react: BroadcastEmail({
              firstName: admin.first_name ?? "Admin",
              subject: "Webhook Failure Digest",
              body,
            }),
            emailType: "broadcast",
          }),
        ),
      );

      // Log any email failures
      results.forEach((result, index) => {
        if (result.status === "rejected") {
          logError(result.reason, {
            action: "cron:webhook-alerts.sendEmail",
            extra: { adminEmail: admins[index]?.email },
          });
        }
      });

      emailSent = true;
    }

    return NextResponse.json({
      success: true,
      failures: failureCount,
      providers: Object.fromEntries(failureRows.map((r) => [r.provider, r.failure_count])),
      emailSent,
    });
  } catch (error) {
    logError(error, { action: "cron:webhook-alerts" });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unknown error" }, { status: 500 });
  }
}
