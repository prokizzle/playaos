/**
 * Givebutter refund processor (PLA-720).
 *
 * Extracted from the webhook handler for testability. Accepts a Deps interface
 * so tests can inject mock DB clients without reaching Postgres.
 *
 * The pgmq queue consumer (Deno Edge Function) calls this processor with
 * the transaction ID from the webhook payload.
 */
import type { RefundDeps, RefundResult } from "./refund-types";

export type { RefundDeps, RefundResult } from "./refund-types";

/**
 * Apply a Givebutter refund to the local payment record.
 *
 * Reverses payment status, associated dues payments, bike rentals, and
 * scholarship usage. Wrapped in a transaction for atomicity.
 */
export async function applyRefund(deps: RefundDeps, transactionId: string, orgId: string): Promise<RefundResult> {
  const { db } = deps;

  try {
    // The lock order of the apply_givebutter_refund RPC, which the production queue path runs:
    // org KEY SHARE, the payment FOR UPDATE, then its dues lines FOR UPDATE in id order
    // (context/knowledge/patterns/event-row-lock-order.md). The payment lock serializes a replay
    // against the first delivery, so the already-refunded short-circuit below holds on redelivery.
    return await db.transaction(async (tx) => {
      await lockOrgKeyShare(tx, orgId);
      // Find the payment by Givebutter transaction id, scoped to the org so a
      // refund event for one org can never touch another org's records.
      const [payment] = await tx
        .select({ id: payments.id, paymentStatus: payments.paymentStatus })
        .from(payments)
        .where(and(eq(payments.givebutterTransactionId, transactionId), eq(payments.orgId, orgId)))
        // Newest first, matching apply_givebutter_refund's `order by created_at desc limit 1`.
        .orderBy(desc(payments.createdAt))
        .limit(1)
        .for("update");

      if (!payment) {
        return { success: false, error: "Payment not found for transaction" };
      }

      const refundedAt = new Date().toISOString();

      // Reverse add-on purchases credited by this transaction (PLA-824) BEFORE the
      // already-refunded short-circuit, so a replay — or a refund of a payment that was
      // refunded before this reversal existed — still converges add-on state. Keyed by the
      // SAME id as payments.givebutterTransactionId (set from the top-level payload id in
      // processGivebutterPayment), org-scoped, status='purchased' so it's a no-op once done.
      // The PLA-674 tier engine reads member_add_ons.status, so a refund must flip it.
      await tx
        .update(memberAddOns)
        .set({ status: "refunded", refundedAt, updatedAt: refundedAt })
        .where(
          and(
            eq(memberAddOns.externalTransactionRef, transactionId),
            eq(memberAddOns.orgId, orgId),
            eq(memberAddOns.status, "purchased"),
          ),
        );

      if (payment.paymentStatus === "refunded") {
        return { success: true, paymentId: payment.id };
      }

      // Mark payment as refunded (id came from the org-scoped lookup above)
      await tx
        .update(payments)
        .set({ paymentStatus: "refunded", refundedAt })
        .where(and(eq(payments.id, payment.id), eq(payments.orgId, orgId)));

      // Reverse dues payments associated with this payment. Each line names the member it covered
      // and its ledger (event, or annual year), which is the scholarship it used.
      const duesWhere = and(eq(duesPayments.paymentId, payment.id), eq(duesPayments.orgId, orgId));
      const lines = await tx
        .select({ userId: duesPayments.userId, eventId: duesPayments.eventId, year: duesPayments.year })
        .from(duesPayments)
        .where(duesWhere)
        .orderBy(asc(duesPayments.id))
        .for("update");
      await tx.update(duesPayments).set({ refunded: true }).where(duesWhere);

      // Reverse bike rentals (linked by the Givebutter transaction ID stored in
      // payment_transaction_id). Scope by org_id — payment_transaction_id is not
      // globally unique across orgs.
      await tx
        .update(bikeRentals)
        .set({ status: "cancelled" })
        .where(and(eq(bikeRentals.paymentTransactionId, transactionId), eq(bikeRentals.orgId, orgId)));

      // Reverse scholarship usage per refunded line: the line's event scholarship, or the annual
      // scholarship of the line's year. A payment with no dues lines resets none; the year is never
      // taken from the payment date (playa-0i3qp.11.4.6).
      await reverseRefundedScholarships(tx, orgId, lines);

      return { success: true, paymentId: payment.id };
    });
  } catch {
    // Don't surface internal error details (DB/constraint info) to the caller.
    return { success: false, error: "Refund processing failed" };
  }
}

// Schema imports (module-level for tree-shaking)
import { bikeRentals, duesPayments, memberAddOns, payments } from "@playa-os/db/schema";
import { and, asc, desc, eq } from "drizzle-orm";

import { lockOrgKeyShare } from "../../participation/org-lock";
import { reverseRefundedScholarships } from "../../payments/refund-scholarships";
