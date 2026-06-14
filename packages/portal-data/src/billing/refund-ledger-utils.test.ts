import { describe, expect, it } from "vitest";

import { centsToAmount, getPaymentTimestamp, isRecord, toCents } from "./refund-ledger-utils";

describe("refund ledger utils", () => {
  it("normalizes payment timestamps", () => {
    expect(getPaymentTimestamp("2026-06-13T00:00:00.000Z")).toBe(Date.parse("2026-06-13T00:00:00.000Z"));
    expect(getPaymentTimestamp("not-a-date")).toBe(0);
    expect(getPaymentTimestamp(null)).toBe(0);
  });

  it("converts between amounts and cents", () => {
    expect(toCents("12.345")).toBe(1235);
    expect(centsToAmount(1235)).toBe(12.35);
    expect(Number.isNaN(toCents("bad"))).toBe(true);
  });

  it("detects plain records", () => {
    expect(isRecord({ refund: true })).toBe(true);
    expect(isRecord(null)).toBe(false);
    expect(isRecord("refund")).toBe(false);
  });
});
