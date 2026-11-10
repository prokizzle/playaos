import { describe, expect, it } from "vitest";

import { reversibleDuesLines } from "./manual-reversal";
import type { MemberRefundLedgerRow } from "./member-refund-ledger";

const row = (overrides: Partial<MemberRefundLedgerRow>): MemberRefundLedgerRow => ({
  paymentId: "pay-1",
  memberId: "member-1",
  description: "Dues",
  total: "0",
  duesType: "base_dues",
  category: "base_dues",
  paymentDate: "2041-05-01T00:00:00Z",
  paymentMethod: "check",
  paymentStatus: "succeeded",
  rawWebhookData: { manual: true },
  payerName: null,
  ...overrides,
});
const base = (total: string) => row({ total });
const rv = (total: string) => row({ total, duesType: "rv_30amp", category: "rv_dues" });
const reversal = (total: string, typed: Partial<MemberRefundLedgerRow> = {}) =>
  row({
    paymentId: "refund-1",
    total,
    rawWebhookData: { manual: true, refund: true, original_payment_id: "pay-1" },
    ...typed,
  });

const remaining = (lines: ReturnType<typeof reversibleDuesLines>) =>
  lines.map((line) => [line.duesType, line.remainingCents]);

describe("reversibleDuesLines (playa-0i3qp.11.87)", () => {
  it("groups the original's lines by dues type", () => {
    const lines = reversibleDuesLines([base("150.00"), base("50.00"), rv("120.00")], "pay-1", 32_000);
    expect(remaining(lines)).toEqual([
      ["base_dues", 20_000],
      ["rv_30amp", 12_000],
    ]);
  });

  it("nets typed reversals of this payment by type", () => {
    const rows = [
      base("200.00"),
      rv("120.00"),
      reversal("-50.00"),
      reversal("-30.00", { duesType: "rv_30amp", category: "rv_dues" }),
    ];
    expect(remaining(reversibleDuesLines(rows, "pay-1", 24_000))).toEqual([
      ["base_dues", 15_000],
      ["rv_30amp", 9_000],
    ]);
  });

  it("ignores another payment's lines and reversals", () => {
    const other = { paymentId: "pay-2" };
    const rows = [
      base("200.00"),
      row({ ...other, total: "999.00" }),
      reversal("-40.00", { rawWebhookData: { manual: true, refund: true, original_payment_id: "pay-2" } }),
    ];
    expect(remaining(reversibleDuesLines(rows, "pay-1", 20_000))).toEqual([["base_dues", 20_000]]);
  });

  it("takes an untyped legacy reversal off the largest type, never past zero", () => {
    // A pre-.11.87 refund of 250 wrote one base_dues line against a 200 base + 120 RV payment: the
    // ledger says 70 is left, so 50 more comes off RV after base nets to zero.
    const rows = [base("200.00"), rv("120.00"), reversal("-250.00")];
    expect(remaining(reversibleDuesLines(rows, "pay-1", 7_000))).toEqual([
      ["base_dues", 0],
      ["rv_30amp", 7_000],
    ]);
  });

  it("trims to the balance when a legacy refund without a link took part of it", () => {
    expect(remaining(reversibleDuesLines([base("200.00"), rv("100.00")], "pay-1", 24_000))).toEqual([
      ["base_dues", 14_000],
      ["rv_30amp", 10_000],
    ]);
  });

  it("refuses a balance the lines cannot hold", () => {
    expect(() => reversibleDuesLines([base("100.00")], "pay-1", 10_001)).toThrow("less than its 10001");
  });
});
