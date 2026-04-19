import type { ScheduledEvent } from "aws-lambda";
import { sql } from "drizzle-orm";

import { getDb } from "../lib/db";

const EXPIRY_WINDOW_DAYS = 7;
const PROACTIVE_REFRESH_HOURS = 48;

type ExpiringToken = {
  user_id: string;
  refresh_token: string;
  token_expires_at: string;
  first_name: string | null;
  email: string;
};

/**
 * Google OAuth Token Expiry Check
 *
 * Finds tokens expiring within the window and identifies those needing
 * proactive refresh so monitoring / admin notifications can be wired in
 * later (see the `_urgent` computation below — currently captured but not
 * emitted).
 *
 * Proactive refresh is not performed in the Lambda version because the
 * Google OAuth config (client ID/secret) is managed by the Next.js app.
 *
 * Schedule: daily at 6am UTC
 */
export const handler = async (_event: ScheduledEvent): Promise<void> => {
  const _start = Date.now();
  const db = getDb();
  const now = new Date();
  const windowEnd = new Date(now.getTime() + EXPIRY_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();

  // postgres-js `execute()` returns the row list directly as an array.
  const rows = await db.execute<ExpiringToken>(sql`
    SELECT gt.user_id, gt.refresh_token, gt.token_expires_at, p.first_name, p.email
    FROM admin_google_tokens gt
    JOIN profiles p ON p.id = gt.user_id
    WHERE gt.token_expires_at <= ${windowEnd}
      AND p.email IS NOT NULL
  `);

  const tokenCount = rows.length;

  if (tokenCount > 0) {
    const proactiveThreshold = new Date(now.getTime() + PROACTIVE_REFRESH_HOURS * 60 * 60 * 1000);
    const _urgent = rows.filter((r: ExpiringToken) => new Date(r.token_expires_at) <= proactiveThreshold);
  } else {
    // no tokens expiring soon
  }
};
