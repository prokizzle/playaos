/**
 * Confirm a refund actually exists in Givebutter before it is mirrored locally.
 *
 * The portal refund button used to write `payment_status = "refunded"` on the
 * operator's say-so alone. One member's refund was mirrored onto a different
 * member's identical-amount payment: Givebutter still showed that transaction
 * succeeded/captured/paid-out with `refunded: false`, but locally it read as
 * unpaid and triggered "dues not paid" nudges for money that was never returned
 * (WAFW-435, follow-up to WAFW-431).
 *
 * Givebutter is the ledger of record for anything it processed, so the local row
 * may only follow it — never lead it.
 */

import type { GivebutterClient } from "./client";
import type { GbTransaction } from "./schemas";

export type RefundVerification =
  | { verified: true; refundedAt: string | null }
  /** Givebutter returned line items and none of them is refunded. */
  | { verified: false; reason: "not_refunded_in_givebutter" }
  /** Givebutter returned no line items, so the refund can be neither confirmed nor denied. */
  | { verified: false; reason: "no_line_items_in_response" };

/** The refunded line of a transaction, if Givebutter has recorded one. */
export function findRefundedLine(transaction: GbTransaction): { refunded_at?: string | null } | null {
  return transaction.transactions?.find((line) => line.refunded === true) ?? null;
}

/**
 * Ask Givebutter whether `transactionId` carries a refund.
 *
 * Throws when the transaction can't be fetched. That is deliberate: an API
 * outage must block the local write rather than fall back to trusting the
 * operator, which is exactly the optimistic path that caused the incident.
 */
export async function verifyGivebutterRefund(
  client: Pick<GivebutterClient, "getTransaction">,
  transactionId: string,
): Promise<RefundVerification> {
  const transaction = await client.getTransaction(transactionId);

  // `transactions` is optional on the response. Absent means we have no evidence
  // either way — still not verified (blocking is the safe side), but it must not
  // be reported as "Givebutter says this was never refunded", which would send an
  // operator looking for a problem that may not exist.
  if (!Array.isArray(transaction.transactions)) {
    return { verified: false, reason: "no_line_items_in_response" };
  }

  const refundedLine = findRefundedLine(transaction);

  if (!refundedLine) return { verified: false, reason: "not_refunded_in_givebutter" };

  return { verified: true, refundedAt: refundedLine.refunded_at ?? null };
}
