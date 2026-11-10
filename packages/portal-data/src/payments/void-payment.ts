import { dbAdmin } from "@playa-os/db/client";
import { duesPayments, payments } from "@playa-os/db/schema";
import { ConflictError, ForbiddenError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { logInfo } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";

import { buildRefundablePaymentOptions } from "../billing/refund-ledger";
import { parseRefundMetadata } from "../billing/refund-metadata";
import { applyProfileLifecycle } from "./dues-scope";
import { readMemberRefundLedger } from "./member-refund-ledger";
import { lockMemberRefundLedger, lockRefundProfiles, type RefundLedger } from "./refund-locks";

export interface VoidManualPaymentInput {
  orgId: string;
  /** The finance admin recording the void, kept on the reversal row as its audit trail. */
  actorProfileId: string;
  memberId: string;
  paymentId: string;
  ledger: RefundLedger;
  reason: string;
  notes: string;
  /** Mirror of the refund dialog's confirmation: demote active → approved if no paid ledger remains. */
  revertStatus: boolean;
}

interface PaymentRow {
  userId: string | null;
  amount: string;
  paymentStatus: string | null;
  refundedAt: string | null;
  givebutterTransactionId: string | null;
  crowdedIntentId: string | null;
  crowdedPaymentId: string | null;
  rawWebhookData: unknown;
}

/** A succeeded manual entry: no provider record behind it, and not itself a reversal. */
function isManualPayment(row: PaymentRow) {
  const metadata = parseRefundMetadata(row.rawWebhookData);
  return (
    row.paymentStatus === "succeeded" &&
    row.refundedAt === null &&
    row.givebutterTransactionId === null &&
    row.crowdedIntentId === null &&
    row.crowdedPaymentId === null &&
    Number(row.amount) > 0 &&
    metadata?.manual === true &&
    !metadata.refund &&
    !metadata.void
  );
}

/**
 * Void a manual dues payment recorded by mistake (a bounced check, a payment marked paid in error;
 * playa-0i3qp.11.78). Append-only, like a refund: a negative payment and dues line reverse the
 * whole remaining balance, and the original row stays `succeeded`. Every dues view sums line totals,
 * so the pair nets to zero, and the reversal row (actor, reason, link to the original) is the audit
 * record.
 *
 * Reconciliation, like recording the payment or refunding it, so an archived event stays open
 * (ADR-132 carve-out). Locks are a refund's (org, the member's ledger rows, then profiles), so a void
 * and a refund of one payment serialize and the second fails the balance check. The profiles are the
 * member's and the payer's, in id order, since the reversal row references the payer.
 */
export async function voidManualPayment(input: VoidManualPaymentInput) {
  const { orgId, memberId, paymentId, ledger } = input;
  return dbAdmin.transaction(async (tx) => {
    await lockMemberRefundLedger(tx, orgId, memberId, ledger);

    const option = buildRefundablePaymentOptions(await readMemberRefundLedger(tx, orgId, memberId, ledger)).find(
      (candidate) => candidate.paymentId === paymentId,
    );
    if (!option) throw new ConflictError("This payment has nothing left to void for this member");

    const [original] = await tx
      .select({
        userId: payments.userId,
        amount: payments.amount,
        paymentStatus: payments.paymentStatus,
        refundedAt: payments.refundedAt,
        givebutterTransactionId: payments.givebutterTransactionId,
        crowdedIntentId: payments.crowdedIntentId,
        crowdedPaymentId: payments.crowdedPaymentId,
        rawWebhookData: payments.rawWebhookData,
      })
      .from(payments)
      .where(and(eq(payments.orgId, orgId), eq(payments.id, paymentId)))
      .limit(1);
    if (!original || !isManualPayment(original)) {
      throw new ValidationError("Only a manual payment can be voided. Refund a provider payment instead.");
    }

    // The reversal mirrors the original: its payment row is the payer's (who may have paid on the
    // member's behalf), its dues line the member's, as recordManualPayment wrote them.
    const payerId = original.userId ?? memberId;
    const memberStatus = await lockRefundProfiles(tx, orgId, memberId, [payerId]);
    if (!memberStatus) throw new ForbiddenError("Member not found in this organization");

    const negative = (-option.remainingRefundable).toFixed(2);
    const [reversal] = await tx
      .insert(payments)
      .values({
        userId: payerId,
        amount: negative,
        paymentMethod: "void",
        paymentStatus: "succeeded",
        paymentDate: new Date().toISOString(),
        rawWebhookData: {
          manual: true,
          void: true,
          member_id: memberId,
          original_payment_id: paymentId,
          original_payment_amount: option.originalAmount.toFixed(2),
          voided_by_profile_id: input.actorProfileId,
          reason: input.reason,
          notes: input.notes,
        },
        orgId,
      })
      .returning({ id: payments.id });
    if (!reversal) throw new Error("Failed to record void");

    // The reversal line joins the original's ledger: the event's lines, or the annual year.
    await tx.insert(duesPayments).values({
      paymentId: reversal.id,
      userId: memberId,
      paidByUserId: payerId !== memberId ? payerId : null,
      description: input.notes ? `Void: ${input.reason}: ${input.notes}` : `Void: ${input.reason}`,
      itemType: "void",
      price: negative,
      discount: "0",
      total: negative,
      quantity: 1,
      category: "base_dues",
      duesType: "base_dues",
      eventId: ledger.eventId ?? null,
      year: ledger.eventId ? null : ledger.year,
      orgId,
    });

    // The refund's rule: demote only when no paid active-year ledger remains, and only when the
    // admin confirmed it (playa-0i3qp.11.3.16, .11.28).
    const demoted = input.revertStatus
      ? await applyProfileLifecycle(tx, orgId, ledger, { action: "voidManualPayment", memberId, to: "approved" })
      : false;

    logInfo("Manual payment voided", {
      action: "payments.void_manual",
      extra: {
        orgId,
        memberId,
        paymentId,
        voidPaymentId: reversal.id,
        amount: option.remainingRefundable,
        actorProfileId: input.actorProfileId,
        eventId: ledger.eventId ?? null,
        year: ledger.year,
        demoted,
      },
    });
    return { voidPaymentId: reversal.id, amount: option.remainingRefundable, demoted };
  });
}
