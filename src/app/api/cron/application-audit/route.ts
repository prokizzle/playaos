import { type NextRequest, NextResponse } from "next/server";

import { and, eq, gt, inArray } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { applications, interviewBookings } from "@/lib/drizzle/schema/schema";
import { logError, logWarning } from "@/lib/errors/logger";

/**
 * Application Status Audit Cron
 * Detects applications stuck in 'interview_scheduled' with no confirmed
 * future booking. Logs for monitoring; email notifications are handled by a third-party service.
 *
 * Vercel cron config (in vercel.json):
 * { "path": "/api/cron/application-audit", "schedule": "0 4 * * *" }
 */
export async function GET(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;

  if (!cronSecret) {
    logWarning("CRON_SECRET not configured", { action: "cron:application-audit" });
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }

  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const now = new Date().toISOString();

    const scheduledApps = await db.query.applications.findMany({
      columns: { id: true, userId: true },
      where: eq(applications.status, "interview_scheduled"),
    });

    if (!scheduledApps || scheduledApps.length === 0) {
      return NextResponse.json({ success: true, desyncCount: 0 });
    }

    const appIds = scheduledApps.map((a) => a.id);

    const validBookings = await db.query.interviewBookings.findMany({
      columns: { applicationId: true },
      where: and(
        inArray(interviewBookings.applicationId, appIds),
        eq(interviewBookings.status, "confirmed"),
        gt(interviewBookings.startsAt, now),
      ),
    });

    const bookedAppIds = new Set(validBookings.map((b) => b.applicationId));
    const desyncApps = scheduledApps.filter((a) => !bookedAppIds.has(a.id));

    if (desyncApps.length === 0) {
      return NextResponse.json({ success: true, desyncCount: 0 });
    }

    logWarning(`Application audit: ${desyncApps.length} desync'd applications found`, {
      action: "cron:application-audit",
    });

    return NextResponse.json({
      success: true,
      desyncCount: desyncApps.length,
    });
  } catch (error) {
    logError(error, { action: "cron:application-audit" });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unknown error" }, { status: 500 });
  }
}
