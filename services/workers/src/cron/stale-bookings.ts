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
    // TODO: notify admins of expired bookings
  }
};
