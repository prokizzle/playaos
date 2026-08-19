import { dbAdmin } from "@playa-os/db/client";
import { payments } from "@playa-os/db/schema";
import { GivebutterClient } from "@playa-os/portal-data/givebutter/client";
import { findRefundedLine } from "@playa-os/portal-data/givebutter/verify-refund";
import { logWarning } from "@playa-os/portal-infra/errors/logger";
import { and, eq, inArray } from "drizzle-orm";

export interface ReconciliationResult {
  orgId: string;
  matched: number;
  mismatched: Array<{ transactionId: string; givebutterAmount: number; localAmount: number }>;
  missing: Array<{ transactionId: string; amount: number }>;
  /** Local rows marked refunded that Givebutter shows as not refunded (PLA-1130). */
  refundMismatches: Array<{ paymentId: string; transactionId: string }>;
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

  const result: ReconciliationResult = { orgId, matched: 0, mismatched: [], missing: [], refundMismatches: [] };

  if (txns.length === 0) return result;

  // Batch-fetch all matching local payments in a single query
  const transactionIds = txns.map((t) => t.id);
  const localPayments = await dbAdmin.query.payments.findMany({
    // Scope to the org — a Givebutter transaction id must only ever match this
    // org's payment, never another tenant's.
    where: and(inArray(payments.givebutterTransactionId, transactionIds), eq(payments.orgId, orgId)),
    columns: { id: true, amount: true, givebutterTransactionId: true, paymentStatus: true },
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

    // Inverse of the refund enqueue path: a local row marked refunded whose
    // Givebutter transaction shows no refund. Detection-only — do not auto-correct.
    // Both `GET /v1/transactions` and `GET /v1/transactions/{id}` return the same resource,
    // with `transactions` required and holding exactly one sub-transaction carrying `refunded`
    // — the list endpoint is not a condensed form. The guard stays because our Zod schema
    // types it optional: only a present, non-refunded array is evidence of a false refund.
    if (Array.isArray(txn.transactions) && !findRefundedLine(txn) && local?.paymentStatus === "refunded") {
      result.refundMismatches.push({ paymentId: local.id, transactionId: txn.id });
      logWarning(
        `Payment ${local.id} is marked refunded locally but Givebutter transaction ${txn.id} shows no refund`,
        {
          action: "reconcileTransactions.refundMismatch",
          extra: {
            paymentId: local.id,
            transactionId: txn.id,
            givebutterStatus: txn.status,
            tag: "gb.transaction.false_refund",
          },
        },
      );
    }
  }

  return result;
}
