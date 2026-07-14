import { dbAdmin } from "@playa-os/db/client";
import { PlanLimitError } from "@playa-os/db/plan-limit-error";
import { emailRetries } from "@playa-os/db/schema";
import { getDefaultEmailFrom, getDefaultEmailFromName } from "@playa-os/portal-data/contracts/emails";
import { and, asc, eq, isNull, lte, or, sql } from "drizzle-orm";

import { getDomain, isCircuitOpen, recordFailure, recordSuccess, tryHalfOpen } from "./circuit-breaker";
import { CIRCUIT_BREAKER_COOLDOWN_MS } from "./circuit-breaker-policy";
import { getEmailProvider } from "./providers/resolve";
import { getNextRetryAt, MAX_RETRIES } from "./retry-config";
import { isSuppressed } from "./suppression";

const BATCH_SIZE = 50;

function fromAddress(): string {
  const name = process.env.EMAIL_FROM_NAME || getDefaultEmailFromName();
  const email = process.env.EMAIL_FROM || getDefaultEmailFrom();
  return `${name} <${email}>`;
}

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
    // Let recovered domain circuits probe on this pass before selecting due rows — every
    // caller (cron + per-org admin path) gets consistent recovery, not just the cron route.
    await tryHalfOpen();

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
        // Legacy rows (pre-PLA-801) carry no stored content — nothing to re-send.
        if (!row.html) {
          await dbAdmin
            .update(emailRetries)
            .set({ status: "dead", updatedAt: new Date().toISOString() })
            .where(eq(emailRetries.id, row.id));
          continue;
        }

        if (await isSuppressed(row.recipientAddress, row.orgId)) {
          await dbAdmin
            .update(emailRetries)
            .set({ status: "suppressed", updatedAt: new Date().toISOString() })
            .where(eq(emailRetries.id, row.id));
          continue;
        }

        // Skip domains whose circuit breaker is open — a failing recipient domain shouldn't
        // burn retry budget. Defer the row past the breaker cooldown (rather than leaving it
        // due) so a backlog of open-circuit rows isn't re-selected at the front of every
        // batch, starving other domains. tryHalfOpen() lets probe traffic through after the
        // same cooldown, so the deferred row gets its chance then.
        const domain = getDomain(row.recipientAddress);
        if (await isCircuitOpen(domain)) {
          await dbAdmin
            .update(emailRetries)
            .set({
              nextRetryAt: new Date(Date.now() + CIRCUIT_BREAKER_COOLDOWN_MS).toISOString(),
              updatedAt: new Date().toISOString(),
            })
            .where(eq(emailRetries.id, row.id));
          continue;
        }

        // Re-send the stored content via the org's provider (same resolution as the
        // original send). Delivered → terminal; a re-failure advances the backoff.
        let delivered = false;
        let terminal = false;
        let lastMessage: string | null = null;
        try {
          const provider = await getEmailProvider(row.orgId);
          await provider.sendEmail({
            from: fromAddress(),
            to: row.recipientAddress,
            subject: row.subject ?? "",
            html: row.html,
          });
          delivered = true;
        } catch (sendErr) {
          // A plan-limit failure means the org can't send at all — retrying is futile.
          if (sendErr instanceof PlanLimitError) terminal = true;
          lastMessage = sendErr instanceof Error ? sendErr.message : String(sendErr);
          // biome-ignore lint/suspicious/noConsole: structured error log
          console.error("[email-retry-executor] retry send failed", sendErr);
        }

        if (delivered) {
          recordSuccess(domain);
          await dbAdmin
            .update(emailRetries)
            .set({ status: "delivered", updatedAt: new Date().toISOString() })
            .where(eq(emailRetries.id, row.id));
        } else if (terminal) {
          await dbAdmin
            .update(emailRetries)
            .set({ status: "dead", updatedAt: new Date().toISOString() })
            .where(eq(emailRetries.id, row.id));
        } else {
          recordFailure(domain);
          const nextCount = (row.retryCount ?? 0) + 1;
          const nextAt = getNextRetryAt(nextCount);
          await dbAdmin
            .update(emailRetries)
            .set({
              status: nextAt ? "pending" : "dead",
              lastSmtpMessage: lastMessage,
              retryCount: nextCount,
              nextRetryAt: nextAt,
              updatedAt: new Date().toISOString(),
            })
            .where(eq(emailRetries.id, row.id));
        }

        attempted++;
      } catch (err) {
        // A DB error on one row shouldn't block the batch — the row stays pending and
        // the next cron run re-attempts it.
        // biome-ignore lint/suspicious/noConsole: structured error log
        console.error("[email-retry-executor]", err);
      }
    }

    return attempted;
  } finally {
    await dbAdmin.execute(sql`SELECT pg_advisory_unlock(90210)`);
  }
}
