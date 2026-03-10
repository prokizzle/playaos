import { type NextRequest, NextResponse } from "next/server";

import { sql } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { logError, logInfo, logWarning } from "@/lib/errors/logger";

/**
 * Stale Interview Bookings Cleanup Cron
 * Expires confirmed bookings whose scheduled time has passed,
 * and reverts the corresponding application status so applicants
 * can re-enter the interview pipeline.
 *
 * Vercel cron config (in vercel.json):
 * { "path": "/api/cron/stale-bookings", "schedule": "0 3 * * *" }
 */
export async function GET(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;

  if (!cronSecret) {
    logWarning("CRON_SECRET not configured", { action: "cron:stale-bookings" });
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }

  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const now = new Date().toISOString();

    // Atomic: expire stale bookings and revert their applications in one transaction
    const result = await db.transaction(async (tx) => {
      // Expire confirmed bookings past their end time, return application IDs
      const expired = await tx.execute<{ id: string; application_id: string }>(sql`
        UPDATE interview_bookings
        SET status = 'expired'
        WHERE status = 'confirmed' AND ends_at < ${now}
        RETURNING id, application_id
      `);

      const expiredRows = expired.rows;
      if (expiredRows.length === 0) {
        return { expired: 0, reverted: 0 };
      }

      // Revert application statuses from 'interview_scheduled' to 'invite_sent'
      const appIds = expiredRows.map((r) => r.application_id);
      const reverted = await tx.execute<{ id: string }>(sql`
        UPDATE applications
        SET status = 'invite_sent'
        WHERE id = ANY(${appIds}::uuid[])
          AND status = 'interview_scheduled'
        RETURNING id
      `);

      return { expired: expiredRows.length, reverted: reverted.rows.length };
    });

    if (result.expired > 0) {
      logInfo(`Stale bookings cron: ${result.expired} expired, ${result.reverted} applications reverted`, {
        action: "cron:stale-bookings",
      });
    }

    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    logError(error, { action: "cron:stale-bookings" });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unknown error" }, { status: 500 });
  }
}
