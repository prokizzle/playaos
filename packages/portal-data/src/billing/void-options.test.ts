import { describe, expect, it } from "vitest";

import { buildRefundablePaymentOptions } from "./refund-ledger";
import type { RefundLedgerRow } from "./refund-ledger-types";
import { buildVoidablePaymentOptions } from "./void-options";

function row(paymentId: string, total: string, rawWebhookData: unknown): RefundLedgerRow {
  return {
    paymentId,
    memberId: "member-1",
    description: "Base dues",
    total,
    paymentDate: "2041-05-01T00:00:00Z",
    paymentMethod: "check",
    paymentStatus: "succeeded",
    rawWebhookData,
    payerName: null,
  };
}

describe("void options (playa-0i3qp.11.78)", () => {
  it("offers manual payments with a balance, never provider payments", () => {
    const rows = [row("manual", "250", { manual: true }), row("givebutter", "250", { id: "gb" })];
    expect(buildVoidablePaymentOptions(rows).map((option) => option.paymentId)).toEqual(["manual"]);
  });

  it("counts a void as a reversal, so a voided payment is neither voidable nor refundable", () => {
    const rows = [
      row("manual", "250", { manual: true }),
      row("void-1", "-250", { manual: true, void: true, original_payment_id: "manual" }),
    ];
    expect(buildVoidablePaymentOptions(rows)).toEqual([]);
    expect(buildRefundablePaymentOptions(rows)).toEqual([]);
  });

  it("offers what a partial refund left", () => {
    const rows = [
      row("manual", "250", { manual: true }),
      row("refund-1", "-100", { manual: true, refund: true, original_payment_id: "manual" }),
    ];
    expect(buildVoidablePaymentOptions(rows)).toMatchObject([{ paymentId: "manual", remainingRefundable: 150 }]);
  });
});
