/**
 * Confirm a refund actually exists in Givebutter before it is mirrored locally.
 *
 * The portal refund dialog used to write a local refund on the operator's
 * say-so. One member's refund was mirrored onto a different member's
 * identical-amount payment: Givebutter still showed that transaction
 * succeeded/captured/paid-out with `refunded: false`, but locally it read as
 * unpaid (WAFW-435 / PLA-1130).
 *
 * Givebutter is the ledger of record for anything it processed, so the local
 * row may only follow it — never lead it.
 */

import { ValidationError } from "@playa-os/portal-infra/errors";

import type { GivebutterClient } from "./client";

export interface GivebutterRefundableTransaction {
  transactions?: Array<{ refunded?: boolean; refunded_at?: string | null }>;
}

export type RefundVerification =
  | { verified: true; refundedAt: string | null }
  /** Givebutter returned line items and none of them is refunded. */
  | { verified: false; reason: "not_refunded_in_givebutter" }
  /** Givebutter returned no line items, so the refund can be neither confirmed nor denied. */
  | { verified: false; reason: "no_line_items_in_response" };

export function findRefundedLine(transaction: GivebutterRefundableTransaction): { refunded_at?: string | null } | null {
  return transaction.transactions?.find((line) => line.refunded === true) ?? null;
}

export function refundBlockedMessage(verification: Extract<RefundVerification, { verified: false }>): string {
  if (verification.reason === "no_line_items_in_response") {
    return "Could not confirm this refund in Givebutter yet. Try again shortly, or issue the refund in Givebutter first.";
  }
  return "Givebutter does not show a refund for this payment. Issue the refund in Givebutter first — it will sync back automatically.";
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

  if (!Array.isArray(transaction.transactions)) {
    return { verified: false, reason: "no_line_items_in_response" };
  }

  const refundedLine = findRefundedLine(transaction);
  if (!refundedLine) return { verified: false, reason: "not_refunded_in_givebutter" };

  return { verified: true, refundedAt: refundedLine.refunded_at ?? null };
}

/**
 * Gate a portal refund write. Manual payments (no Givebutter id) skip.
 * A linked Givebutter payment must already show a refund there.
 */
export async function requireVerifiedGivebutterRefund(
  client: Pick<GivebutterClient, "getTransaction"> | null,
  givebutterTransactionId: string | null | undefined,
): Promise<{ skipped: true } | { skipped: false; refundedAt: string | null }> {
  if (!givebutterTransactionId) return { skipped: true };
  if (!client) {
    throw new ValidationError(
      "Givebutter is not connected, so this payment cannot be refunded from the portal. Issue the refund in Givebutter first.",
    );
  }

  const verification = await verifyGivebutterRefund(client, givebutterTransactionId);
  if (!verification.verified) {
    throw new ValidationError(refundBlockedMessage(verification));
  }
  return { skipped: false, refundedAt: verification.refundedAt };
}
