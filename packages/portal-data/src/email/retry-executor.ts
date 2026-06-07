import { db } from "@playa-os/db/client";
import { emailRetries } from "@playa-os/db/schema";
import { and, asc, eq, lte, sql } from "drizzle-orm";

import { classifyFailure, getNextRetryAt, isPermanentFailure, MAX_RETRIES } from "./retry-config";

const BATCH_SIZE = 50;

/**
 * Process a batch of pending retries that are due.
 *
 * Returns the number of retries attempted so the cron can report back.
 * Awaits each retry serially to avoid blowing through ESP rate limits.
 * Advisory lock prevents concurrent cron overlaps.
 */
export async function processDueRetries(orgId?: string): Promise<number> {
  // Advisory lock: only one cron instance processes retries at a time.
  // Lock ID 90210 = arbitrary unique ID for email retry cron.
  const lockResult = await db.execute(sql`SELECT pg_try_advisory_lock(90210) AS locked`);
  const rows = (lockResult as unknown as { rows: Array<{ locked: boolean }> }).rows;
  if (!rows?.[0]?.locked) {
    return 0; // Another cron instance is running
  }

  try {
    const where = orgId
      ? and(eq(emailRetries.orgId, orgId), eq(emailRetries.status, "pending"))
      : and(
          lte(emailRetries.nextRetryAt, new Date().toISOString()),
          eq(emailRetries.status, "pending"),
          sql`${emailRetries.retryCount} < ${MAX_RETRIES}`,
        );

    const dueRows = await db
      .select()
      .from(emailRetries)
      .where(where)
      .orderBy(asc(emailRetries.nextRetryAt))
      .limit(BATCH_SIZE);

    let attempted = 0;

    for (const row of dueRows) {
      try {
        // Placeholder: actual email send will be wired when retry registry
        // is fully integrated with sendEmail(). For now, mark as attempted.
        // The retry executor is the structural bridge — sendEmail() is the
        // final step when the full adapter is in place.

        // Advance retry count and compute next backoff
        const nextCount = (row.retryCount ?? 0) + 1;
        const nextAt = getNextRetryAt(nextCount);

        await db
          .update(emailRetries)
          .set({
            status: nextAt ? "pending" : "dead",
            retryCount: nextCount,
            nextRetryAt: nextAt,
            updatedAt: new Date().toISOString(),
          })
          .where(eq(emailRetries.id, row.id));

        attempted++;
      } catch {
        // Individual retry failure shouldn't block the batch
        await db
          .update(emailRetries)
          .set({
            status: "soft_bounced",
            updatedAt: new Date().toISOString(),
          })
          .where(eq(emailRetries.id, row.id));
      }
    }

    return attempted;
  } finally {
    await db.execute(sql`SELECT pg_advisory_unlock(90210)`);
  }
}
