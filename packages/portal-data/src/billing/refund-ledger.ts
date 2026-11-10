import type { RefundablePaymentAccumulator, RefundablePaymentOption, RefundLedgerRow } from "./refund-ledger-types";
import { getPaymentTimestamp, toCents } from "./refund-ledger-utils";
import { parseRefundMetadata } from "./refund-metadata";
import { toRefundablePaymentOption } from "./refund-option-presenter";

export type { RefundablePaymentOption, RefundLedgerRow } from "./refund-ledger-types";
export { parseRefundMetadata } from "./refund-metadata";

export function buildRefundablePaymentOptions(rows: RefundLedgerRow[]): RefundablePaymentOption[] {
  const originals = new Map<string, RefundablePaymentAccumulator>();
  const refundedTotals = new Map<string, number>();
  const legacyRefundTotals = new Map<string, number>();

  for (const row of rows) {
    if (!row.memberId) {
      continue;
    }

    const totalCents = toCents(row.total);
    if (!Number.isFinite(totalCents)) {
      continue;
    }

    const metadata = parseRefundMetadata(row.rawWebhookData);
    // A void (playa-0i3qp.11.78) reverses its original exactly as a refund does, so it consumes the
    // refundable balance: a voided payment cannot be refunded or voided again.
    if (totalCents < 0 && row.paymentStatus === "succeeded" && (metadata?.refund || metadata?.void)) {
      const refundAmountCents = Math.abs(totalCents);

      if (metadata.original_payment_id) {
        const refundKey = `${row.memberId}:${metadata.original_payment_id}`;
        refundedTotals.set(refundKey, (refundedTotals.get(refundKey) ?? 0) + refundAmountCents);
      } else {
        legacyRefundTotals.set(row.memberId, (legacyRefundTotals.get(row.memberId) ?? 0) + refundAmountCents);
      }

      continue;
    }

    if (totalCents <= 0 || row.paymentStatus !== "succeeded") {
      continue;
    }

    const optionKey = `${row.memberId}:${row.paymentId}`;
    const existing = originals.get(optionKey);

    if (existing) {
      existing.originalAmountCents += totalCents;
      continue;
    }

    originals.set(optionKey, {
      paymentId: row.paymentId,
      memberId: row.memberId,
      description: row.description?.trim() || "Payment",
      paymentDate: row.paymentDate,
      paymentMethod: row.paymentMethod,
      payerName: row.payerName,
      originalAmountCents: totalCents,
      refundedAmountCents: 0,
      remainingRefundableCents: totalCents,
    });
  }

  const options = [...originals.values()]
    .map((option) => {
      const refundedAmountCents = refundedTotals.get(`${option.memberId}:${option.paymentId}`) ?? 0;
      return {
        ...option,
        refundedAmountCents,
        remainingRefundableCents: Math.max(0, option.originalAmountCents - refundedAmountCents),
      };
    })
    .sort((left, right) => {
      return getPaymentTimestamp(right.paymentDate) - getPaymentTimestamp(left.paymentDate);
    });

  for (const [memberId, legacyRefundTotal] of legacyRefundTotals) {
    let remainingLegacyRefundCents = legacyRefundTotal;

    for (const option of options) {
      if (option.memberId !== memberId || remainingLegacyRefundCents <= 0) {
        continue;
      }

      const appliedRefundCents = Math.min(option.remainingRefundableCents, remainingLegacyRefundCents);
      option.refundedAmountCents += appliedRefundCents;
      option.remainingRefundableCents -= appliedRefundCents;
      remainingLegacyRefundCents -= appliedRefundCents;
    }
  }

  return options.filter((option) => option.remainingRefundableCents > 0).map(toRefundablePaymentOption);
}
