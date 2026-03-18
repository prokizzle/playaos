import { applications, interviewBookings } from "@playa-os/db/schema";
import type { ScheduledEvent } from "aws-lambda";
import { and, eq, gt, inArray } from "drizzle-orm";

import { getDb } from "../lib/db";

/**
 * Application Status Audit
 *
 * Detects applications stuck in 'interview_scheduled' with no confirmed
 * future booking. Logs for monitoring so ops teams can investigate.
 *
 * Schedule: daily at 4am UTC
 */
export const handler = async (_event: ScheduledEvent): Promise<void> => {
  const _start = Date.now();
  const db = getDb();
  const now = new Date().toISOString();

  const scheduledApps = await db.query.applications.findMany({
    columns: { id: true, userId: true },
    where: eq(applications.status, "interview_scheduled"),
  });

  if (!scheduledApps || scheduledApps.length === 0) {
    return;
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

  if (desyncApps.length > 0) {
    // TODO: notify admins of de-synced applications
  } else {
    // all applications are in sync
  }
};
