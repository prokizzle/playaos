import { buildRefundablePaymentOptions } from "./refund-ledger";
import type { RefundablePaymentOption, RefundLedgerRow } from "./refund-ledger-types";
import { parseRefundMetadata } from "./refund-metadata";

/**
 * The payments an admin may void (playa-0i3qp.11.78): manual entries with a balance left to
 * reverse. A provider payment is corrected by its refund instead. The void writer re-checks the
 * payment row under lock, so this only shapes the dialog.
 */
export function buildVoidablePaymentOptions(rows: RefundLedgerRow[]): RefundablePaymentOption[] {
  const manualIds = new Set(
    rows
      .filter((row) => {
        const metadata = parseRefundMetadata(row.rawWebhookData);
        return Number(row.total) > 0 && metadata?.manual && !metadata.refund && !metadata.void;
      })
      .map((row) => row.paymentId),
  );
  return buildRefundablePaymentOptions(rows).filter((option) => manualIds.has(option.paymentId));
}
