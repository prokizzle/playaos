import { db } from "@playa-os/db/client";
import { payments } from "@playa-os/db/schema";
import { GivebutterClient } from "@playa-os/portal-data/givebutter/client";
import { and, eq, inArray } from "drizzle-orm";

export interface ReconciliationResult {
  orgId: string;
  matched: number;
  mismatched: Array<{ transactionId: string; givebutterAmount: number; localAmount: number }>;
  missing: Array<{ transactionId: string; amount: number }>;
}

/** Max transactions fetched per reconciliation run. */
const RECONCILE_PAGE_SIZE = 100;
/** Lookback window for reconciliation (covers the cron cadence with margin). */
const RECONCILE_WINDOW_MS = 2 * 60 * 60 * 1000;
/** Amounts within this tolerance (currency rounding) are treated as matching. */
const AMOUNT_TOLERANCE = 0.01;

/** Compare Givebutter transactions against local payment records for the last 2 hours. */
export async function reconcileTransactions(orgId: string, apiKey: string): Promise<ReconciliationResult> {
  const client = new GivebutterClient(apiKey);

  const after = new Date(Date.now() - RECONCILE_WINDOW_MS).toISOString();
  const txns = await client.getTransactions({ limit: RECONCILE_PAGE_SIZE, after });

  const result: ReconciliationResult = { orgId, matched: 0, mismatched: [], missing: [] };

  if (txns.data.length === 0) return result;

  // Batch-fetch all matching local payments in a single query
  const transactionIds = txns.data.map((t) => t.id);
  const localPayments = await db.query.payments.findMany({
    // Scope to the org — a Givebutter transaction id must only ever match this
    // org's payment, never another tenant's.
    where: and(inArray(payments.givebutterTransactionId, transactionIds), eq(payments.orgId, orgId)),
    columns: { amount: true, givebutterTransactionId: true },
  });

  // Build lookup map by Givebutter transaction ID
  const localByTxnId = new Map(localPayments.map((p) => [p.givebutterTransactionId, p]));

  for (const txn of txns.data) {
    const local = localByTxnId.get(txn.id);

    if (!local) {
      result.missing.push({ transactionId: txn.id, amount: txn.amount });
    } else if (Math.abs(Number(local.amount) - txn.amount) > AMOUNT_TOLERANCE) {
      result.mismatched.push({
        transactionId: txn.id,
        givebutterAmount: txn.amount,
        localAmount: Number(local.amount),
      });
    } else {
      result.matched++;
    }
  }

  return result;
}
