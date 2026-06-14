import type { RefundablePaymentAccumulator, RefundablePaymentOption } from "./refund-ledger-types";
import { centsToAmount } from "./refund-ledger-utils";

export function toRefundablePaymentOption(option: RefundablePaymentAccumulator): RefundablePaymentOption {
  return {
    paymentId: option.paymentId,
    memberId: option.memberId,
    description: option.description,
    paymentDate: option.paymentDate,
    paymentMethod: option.paymentMethod,
    payerName: option.payerName,
    originalAmount: centsToAmount(option.originalAmountCents),
    refundedAmount: centsToAmount(option.refundedAmountCents),
    remainingRefundable: centsToAmount(option.remainingRefundableCents),
  };
}
