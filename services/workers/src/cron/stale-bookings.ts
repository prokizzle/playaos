import type { ScheduledEvent } from "aws-lambda";
import { sql } from "drizzle-orm";

import { getDb } from "../lib/db";

/**
 * Stale Interview Bookings Cleanup
 *
 * Expires confirmed bookings whose scheduled time has passed,
 * and reverts the corresponding application status so applicants
 * can re-enter the interview pipeline.
 *
 * Schedule: daily at 3am UTC
 */
export const handler = async (_event: ScheduledEvent): Promise<void> => {
  const _start = Date.now();
  const db = getDb();
  const now = new Date().toISOString();

  // Atomic: expire stale bookings and revert their applications in a single statement (HTTP driver-safe).
  // postgres-js `execute()` returns the row list directly as an array.
  const rows = await db.execute<{ expired: number; reverted: number }>(sql`
    WITH expired AS (
      UPDATE interview_bookings
      SET status = 'expired'
      WHERE status = 'confirmed' AND ends_at < ${now}
      RETURNING application_id
    ),
    reverted AS (
      UPDATE applications
      SET status = 'invite_sent'
      WHERE id IN (SELECT application_id FROM expired)
        AND status = 'interview_scheduled'
      RETURNING id
    )
    SELECT
      (SELECT COUNT(*)::int FROM expired) AS expired,
      (SELECT COUNT(*)::int FROM reverted) AS reverted
  `);

  const summary = rows[0] ?? { expired: 0, reverted: 0 };

  if (summary.expired > 0) {
    // TODO: notify admins of expired bookings
  }
};
