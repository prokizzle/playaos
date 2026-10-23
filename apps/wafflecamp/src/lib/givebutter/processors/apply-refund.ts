import { identifyFromDb } from "@/lib/analytics";
import { notifyAdminsOfMemberChange } from "@/lib/notifications/logistics";

import type { ProcessorDeps } from "./types";

export interface RefundPayer {
  id: string;
  name: string | null;
  email: string;
  status: string | null;
}

/**
 * Process a Givebutter refund: update payment status, mark dues as refunded,
 * reverse bike rental deposit, reverse scholarship, and notify admins.
 */
export const applyRefundToPayment = async (
  deps: ProcessorDeps,
  paymentId: string,
  payer: RefundPayer,
  refundedAt: string,
  transactionId?: string,
  amount?: number,
): Promise<{ skipped: boolean }> => {
  const { admin, logInfo, logWarning } = deps;
  const { data: claimed, error: claimError } = await admin
    .from("payments")
    .update({ payment_status: "refunded", refunded_at: refundedAt })
    .eq("id", paymentId)
    .in("payment_status", ["succeeded", "pending"])
    .select("id");

  if (claimError) throw new Error(`Failed to claim refund on payment ${paymentId}: ${claimError.message}`);

  if (!claimed || claimed.length === 0) {
    const { data: paymentRow, error: lookupError } = await admin
      .from("payments")
      .select("payment_status")
      .eq("id", paymentId)
      .maybeSingle();

    if (lookupError) {
      throw new Error(`Failed to lookup payment after refund claim miss: ${lookupError.message}`);
    }

    if (!paymentRow) {
      throw new Error(`Payment not found: ${paymentId}`);
    }

    if (paymentRow.payment_status === "refunded") {
      logInfo(`Payment ${paymentId} already refunded, skipping`, { action: "applyRefundToPayment" });
      return { skipped: true };
    }

    logWarning(`Payment ${paymentId} not claimable for refund (status=${paymentRow.payment_status}), skipping`, {
      action: "applyRefundToPayment.notClaimable",
      extra: { payment_id: paymentId, payment_status: paymentRow.payment_status },
    });
    return { skipped: true };
  }

  const { data: refundedDues, error: refundDuesError } = await admin
    .from("dues_payments")
    .update({ refunded: true })
    .eq("payment_id", paymentId)
    .select("user_id, dues_type");
  if (refundDuesError) throw new Error(`Failed to mark dues_payments as refunded: ${refundDuesError.message}`);

  if (transactionId) {
    const { data: linkedRentals } = await admin
      .from("bike_rentals")
      .select("id, status")
      .eq("payment_transaction_id", transactionId);

    // Payment transaction IDs are treated as a 1:1 rental link; ignore defensive duplicates.
    const linkedRental = linkedRentals?.[0];
    if (linkedRental && linkedRental.status === "reserved") {
      const { error: rentalRevertError } = await admin
        .from("bike_rentals")
        .update({ status: "pending_payment", deposit_paid: false, updated_at: new Date().toISOString() })
        .eq("id", linkedRental.id);
      if (rentalRevertError) throw new Error(`Failed to revert bike rental: ${rentalRevertError.message}`);
    }
  }

  const currentYear = new Date().getFullYear();
  const { data: usedScholarship, error: usedScholarshipError } = await admin
    .from("scholarships")
    .select("id, givebutter_discount_code_id")
    .eq("user_id", payer.id)
    .eq("year", currentYear)
    .eq("status", "used")
    .single();

  if (usedScholarshipError && usedScholarshipError.code !== "PGRST116") {
    throw new Error(`Failed to lookup used scholarship: ${usedScholarshipError.message}`);
  }

  if (usedScholarship) {
    const { error: revertScholarshipError } = await admin
      .from("scholarships")
      .update({ status: "assigned", used_at: null })
      .eq("id", usedScholarship.id);
    if (revertScholarshipError) throw new Error(`Failed to revert scholarship: ${revertScholarshipError.message}`);

    logWarning("Scholarship reverted to assigned after refund — code in Givebutter still inactive", {
      action: "applyRefundToPayment.scholarshipRevert",
      extra: {
        scholarship_id: usedScholarship.id,
        gb_code_id: usedScholarship.givebutter_discount_code_id,
        payer_id: payer.id,
      },
    });
  }

  const affectedUserIds = [...new Set((refundedDues ?? []).map((d) => d.user_id).filter(Boolean))] as string[];
  if (!affectedUserIds.includes(payer.id)) affectedUserIds.push(payer.id);

  for (const userId of affectedUserIds) {
    identifyFromDb(userId);
  }

  const refundedDuesTypes = (refundedDues ?? []).map((d) => d.dues_type);
  notifyAdminsOfMemberChange({
    memberName: payer.name || payer.email,
    memberId: payer.id,
    changeType: "Payment Refund",
    changeDetails: [
      transactionId ? `Transaction ${transactionId} was refunded` : `Payment ${paymentId} was manually refunded`,
      ...(amount != null ? [`Amount: $${amount}`] : []),
      `Affected dues types: ${refundedDuesTypes.filter(Boolean).join(", ") || "none"}`,
    ],
  });

  return { skipped: false };
};
