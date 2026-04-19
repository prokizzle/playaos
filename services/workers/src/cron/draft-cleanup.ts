import type { ScheduledEvent } from "aws-lambda";
import { sql } from "drizzle-orm";

import { getDb } from "../lib/db";

const STALE_DAYS = 30;

/**
 * Expired Draft Application Cleanup
 *
 * Deletes application drafts abandoned for more than 30 days and captures the
 * deleted IDs so that audit logging / admin notifications can be wired in
 * later (see TODO below).
 *
 * Schedule: daily at 2am UTC
 */
export const handler = async (_event: ScheduledEvent): Promise<void> => {
  const _start = Date.now();
  const db = getDb();
  const cutoff = new Date(Date.now() - STALE_DAYS * 24 * 60 * 60 * 1000).toISOString();

  // postgres-js `execute()` returns the row list directly as an array.
  const rows = await db.execute<{ id: string; user_id: string }>(sql`
      DELETE FROM applications
      WHERE status = 'draft' AND updated_at < ${cutoff}
      RETURNING id, user_id
    `);

  if (rows.length > 0) {
    // TODO: notify admins of deleted drafts
  } else {
    // no stale drafts found
  }
};
