import { dbAdmin } from "@playa-os/db/client";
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

  // Givebutter's `after` param is a pagination cursor, not a time filter, and the
  // API exposes no created-at filter — so fetch the most recent transactions
  // (returned newest-first) and enforce the lookback window client-side. Compute
  // the cutoff before the request so a slow call or 429 retry can't shrink the
  // window and skip transactions near the boundary.
  const cutoffMs = Date.now() - RECONCILE_WINDOW_MS;
  const response = await client.getTransactions({ limit: RECONCILE_PAGE_SIZE });
  const txns = response.data.filter((t) => Date.parse(t.created_at) >= cutoffMs);

  const result: ReconciliationResult = { orgId, matched: 0, mismatched: [], missing: [] };

  if (txns.length === 0) return result;

  // Batch-fetch all matching local payments in a single query
  const transactionIds = txns.map((t) => t.id);
  const localPayments = await dbAdmin.query.payments.findMany({
    // Scope to the org — a Givebutter transaction id must only ever match this
    // org's payment, never another tenant's.
    where: and(inArray(payments.givebutterTransactionId, transactionIds), eq(payments.orgId, orgId)),
    columns: { amount: true, givebutterTransactionId: true },
  });

  // Build lookup map by Givebutter transaction ID
  const localByTxnId = new Map(localPayments.map((p) => [p.givebutterTransactionId, p]));

  for (const txn of txns) {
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
