import { dbAdmin } from "@playa-os/db/client";
import { emailRetries } from "@playa-os/db/schema";
import { and, asc, eq, isNull, lte, or, sql } from "drizzle-orm";

import { getNextRetryAt, MAX_RETRIES } from "./retry-config";

const BATCH_SIZE = 50;

/**
 * Process a batch of pending retries that are due.
 *
 * Returns the number of retries attempted so the cron can report back.
 * Awaits each retry serially to avoid blowing through ESP rate limits.
 * Advisory lock prevents concurrent cron overlaps. Session-level lock is
 * appropriate here because serverless functions reuse connections within
 * a single request — a second concurrent invocation acquires a new
 * connection and will be blocked by the lock.
 */
export async function processDueRetries(orgId?: string): Promise<number> {
  // Advisory lock: only one cron instance processes retries at a time.
  // Lock ID 90210 = arbitrary unique ID for email retry cron.
  // dbAdmin.execute returns an array of rows directly (postgres-js), not { rows }.
  const lockResult = (await dbAdmin.execute(sql`SELECT pg_try_advisory_lock(90210) AS locked`)) as unknown as Array<{
    locked: boolean;
  }>;
  if (!lockResult?.[0]?.locked) {
    return 0; // Another cron instance is running
  }

  try {
    // Common conditions: pending status + due (or explicit retry via orgId)
    const baseWhere = orgId
      ? and(
          eq(emailRetries.orgId, orgId),
          eq(emailRetries.status, "pending"),
          or(lte(emailRetries.nextRetryAt, new Date().toISOString()), isNull(emailRetries.nextRetryAt)),
          sql`${emailRetries.retryCount} < ${MAX_RETRIES}`,
        )
      : and(
          lte(emailRetries.nextRetryAt, new Date().toISOString()),
          eq(emailRetries.status, "pending"),
          sql`${emailRetries.retryCount} < ${MAX_RETRIES}`,
        );

    const dueRows = await dbAdmin
      .select()
      .from(emailRetries)
      .where(baseWhere)
      .orderBy(asc(emailRetries.nextRetryAt))
      .limit(BATCH_SIZE);

    let attempted = 0;

    for (const row of dueRows) {
      try {
        // Advance retry count and compute next backoff
        const nextCount = (row.retryCount ?? 0) + 1;
        const nextAt = getNextRetryAt(nextCount);

        await dbAdmin
          .update(emailRetries)
          .set({
            status: nextAt ? "pending" : "dead",
            retryCount: nextCount,
            nextRetryAt: nextAt,
            updatedAt: new Date().toISOString(),
          })
          .where(eq(emailRetries.id, row.id));

        attempted++;
      } catch (err) {
        // Individual DB error shouldn't block the batch. Log and skip —
        // don't mark soft_bounced (the row state wasn't updated, so
        // the next cron run will re-attempt it naturally).
        // biome-ignore lint/suspicious/noConsole: structured error log
        console.error("[email-retry-executor]", err);
      }
    }

    return attempted;
  } finally {
    await dbAdmin.execute(sql`SELECT pg_advisory_unlock(90210)`);
  }
}
