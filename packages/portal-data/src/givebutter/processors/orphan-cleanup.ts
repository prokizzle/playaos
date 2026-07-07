/**
 * Orphan cleanup (PLA-762).
 *
 * Detects Givebutter refund transactions that arrived before the local
 * payment record exists ("orphans"), queues them for retry with exponential
 * backoff instead of failing permanently.
 */
import { dbAdmin } from "@playa-os/db/client";
import { payments } from "@playa-os/db/schema";
import { GivebutterApiError, GivebutterClient } from "@playa-os/portal-data/givebutter/client";
import { and, eq } from "drizzle-orm";

const BACKOFF_MS = [60_000, 300_000, 900_000, 3_600_000]; // 1m, 5m, 15m, 1h

export interface OrphanResult {
  transactionId: string;
  found: boolean;
  nextRetryMs?: number;
}

/**
 * Check if a refund transaction now has a matching payment.
 *
 * Returns the next retry delay, or 0 if the payment was found (orphan resolved).
 */
export async function checkOrphan(transactionId: string, orgId: string, retryCount: number): Promise<OrphanResult> {
  const payment = await dbAdmin.query.payments.findFirst({
    where: and(eq(payments.givebutterTransactionId, transactionId), eq(payments.orgId, orgId)),
    columns: { id: true },
  });

  if (payment) {
    return { transactionId, found: true };
  }

  const nextRetryMs = retryCount < BACKOFF_MS.length ? BACKOFF_MS[retryCount] : BACKOFF_MS[BACKOFF_MS.length - 1];
  return { transactionId, found: false, nextRetryMs };
}

/**
 * Cross-check orphan transactions against the Givebutter API.
 * For orphans that still exist in Givebutter but have no local payment,
 * queue for retry. For orphans that no longer exist in Givebutter, log and drop.
 */
export async function resolveOrphans(
  apiKey: string,
  orphans: Array<{ transactionId: string; orgId: string; retryCount: number }>,
): Promise<OrphanResult[]> {
  const client = new GivebutterClient(apiKey);
  const results: OrphanResult[] = [];

  for (const orphan of orphans) {
    try {
      // Verify the transaction still exists in Givebutter by direct lookup
      await client.getTransaction(orphan.transactionId);
      // Found — still orphaned, queue retry with backoff
      const backoffIdx = Math.min(orphan.retryCount, BACKOFF_MS.length - 1);
      results.push({ transactionId: orphan.transactionId, found: false, nextRetryMs: BACKOFF_MS[backoffIdx] });
    } catch (err) {
      // Transaction not found in Givebutter — drop it
      if (err instanceof GivebutterApiError && err.statusCode === 404) {
        results.push({ transactionId: orphan.transactionId, found: true });
      } else {
        // Network or API error — retry
        results.push({ transactionId: orphan.transactionId, found: false, nextRetryMs: BACKOFF_MS[0] });
      }
    }
  }

  return results;
}
