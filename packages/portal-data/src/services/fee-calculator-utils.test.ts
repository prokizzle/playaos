import { describe, expect, it } from "vitest";

import { calculateDiscountAmount, isDiscountCurrentlyValid, selectFeeTierName } from "./fee-calculator-utils";

describe("selectFeeTierName", () => {
  it("selects the base tier when the member is not in an RV shelter", () => {
    // D2: the canonical base-dues fee tier is named base_dues.
    expect(selectFeeTierName("tent", 50)).toBe("base_dues");
    expect(selectFeeTierName(null, 50)).toBe("base_dues");
  });

  it("selects RV fee tiers from amperage", () => {
    expect(selectFeeTierName("rv", 30)).toBe("rv_30amp");
    expect(selectFeeTierName("rv", 50)).toBe("rv_50amp");
  });
});

describe("isDiscountCurrentlyValid", () => {
  it("accepts open-ended and in-range dates", () => {
    const now = new Date("2026-06-13T00:00:00.000Z");

    expect(isDiscountCurrentlyValid({ now })).toBe(true);
    expect(isDiscountCurrentlyValid({ validFrom: "2026-06-01", validUntil: "2026-06-30", now })).toBe(true);
  });

  it("rejects discounts outside the active date range", () => {
    const now = new Date("2026-06-13T00:00:00.000Z");

    expect(isDiscountCurrentlyValid({ validFrom: "2026-06-14", now })).toBe(false);
    expect(isDiscountCurrentlyValid({ validUntil: "2026-06-12", now })).toBe(false);
  });
});

describe("calculateDiscountAmount", () => {
  it("calculates fixed, percent, and set-price discounts", () => {
    expect(calculateDiscountAmount({ baseAmount: 200, discountType: "fixed", discountValue: "25" })).toBe(25);
    expect(calculateDiscountAmount({ baseAmount: 200, discountType: "percent", discountValue: "10" })).toBe(20);
    expect(calculateDiscountAmount({ baseAmount: 200, discountType: "set_price", discountValue: "150" })).toBe(50);
  });
});
