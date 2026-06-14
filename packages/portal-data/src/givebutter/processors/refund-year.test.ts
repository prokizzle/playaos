import { describe, expect, it } from "vitest";

import { getRefundPaymentYear } from "./refund-year";

describe("getRefundPaymentYear", () => {
  it("derives the year from the payment date string", () => {
    expect(getRefundPaymentYear("2025-08-29T12:00:00.000Z")).toBe(2025);
  });
});
