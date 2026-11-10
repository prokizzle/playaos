import type { Tx } from "@playa-os/db";
import { duesPayments, payments, profiles } from "@playa-os/db/schema";
import { and, eq, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import type { RefundLedgerRow } from "../billing/refund-ledger-types";
import type { RefundLedger } from "./refund-locks";

/**
 * One member's ledger rows in a refund ledger (an event's lines, or a year's annual lines), the
 * input `buildRefundablePaymentOptions` caps a reversal by. Refund and void read it under
 * `lockMemberRefund`, so both see each other's committed reversals (playa-0i3qp.11.78).
 */
export async function readMemberRefundLedger(
  tx: Pick<Tx, "select">,
  orgId: string,
  memberId: string,
  ledger: RefundLedger,
): Promise<RefundLedgerRow[]> {
  const payers = alias(profiles, "refund_payers");
  const lines = ledger.eventId
    ? eq(duesPayments.eventId, ledger.eventId)
    : and(eq(duesPayments.year, ledger.year), isNull(duesPayments.eventId));
  return tx
    .select({
      paymentId: payments.id,
      memberId: duesPayments.userId,
      description: duesPayments.description,
      total: duesPayments.total,
      paymentDate: payments.paymentDate,
      paymentMethod: payments.paymentMethod,
      paymentStatus: payments.paymentStatus,
      rawWebhookData: payments.rawWebhookData,
      payerName: payers.name,
    })
    .from(duesPayments)
    .innerJoin(payments, and(eq(duesPayments.paymentId, payments.id), eq(payments.orgId, orgId)))
    .leftJoin(payers, and(eq(payments.userId, payers.id), eq(payers.orgId, orgId)))
    .where(and(eq(duesPayments.userId, memberId), lines, eq(duesPayments.orgId, orgId)));
}
