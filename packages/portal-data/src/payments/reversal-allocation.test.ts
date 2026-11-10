import { describe, expect, it } from "vitest";

import { allocateReversal, type Reversible, toCents } from "./reversal-allocation";

interface Line extends Reversible {
  duesType: string;
  category: string;
}

const base = (remainingCents: number): Line => ({
  duesType: "base_dues",
  category: "base_dues",
  remainingCents,
});
const rv = (remainingCents: number): Line => ({ duesType: "rv_dues", category: "rv_dues", remainingCents });

describe("allocateReversal (playa-0i3qp.11.87)", () => {
  it("reverses a single-type payment as one line", () => {
    expect(allocateReversal([base(25_000)], 10_000)).toEqual([{ line: base(25_000), amountCents: 10_000 }]);
  });

  it("reverses each type's remaining on a full refund", () => {
    expect(allocateReversal([base(25_000), rv(15_000)], 40_000)).toEqual([
      { line: base(25_000), amountCents: 25_000 },
      { line: rv(15_000), amountCents: 15_000 },
    ]);
  });

  it("splits a partial refund pro-rata by remaining", () => {
    expect(allocateReversal([base(25_000), rv(15_000)], 8_000)).toEqual([
      { line: base(25_000), amountCents: 5_000 },
      { line: rv(15_000), amountCents: 3_000 },
    ]);
  });

  it("gives the rounding cents to the largest line", () => {
    // 100 cents over 1:1:1 is 33 each with 1 left, which goes to the largest (the first of equals).
    expect(allocateReversal([base(1_000), rv(1_000), rv(1_000)], 100).map((s) => s.amountCents)).toEqual([34, 33, 33]);
    expect(allocateReversal([rv(1_000), base(3_000)], 99).map((s) => s.amountCents)).toEqual([24, 75]);
    expect(allocateReversal([base(1), rv(1), base(1)], 2).map((s) => s.amountCents)).toEqual([1, 1]);
  });

  it("never reverses more than a line's remaining, even near the full amount", () => {
    // 101 of 102: floors are 99, 0, 0 and the 2 leftover cents cannot all go to the largest.
    expect(allocateReversal([base(100), rv(1), rv(1)], 101).map((s) => s.amountCents)).toEqual([100, 1]);
  });

  it("splits a second partial refund by what the first left", () => {
    // After 8,000 of 40,000 (5,000 base, 3,000 RV), 20,000 base and 12,000 RV remain.
    expect(allocateReversal([base(20_000), rv(12_000)], 16_000).map((s) => s.amountCents)).toEqual([10_000, 6_000]);
  });

  it("skips a type with nothing remaining", () => {
    expect(allocateReversal([base(0), rv(15_000)], 15_000)).toEqual([{ line: rv(15_000), amountCents: 15_000 }]);
  });

  it.each([
    [0, "positive whole number"],
    [10.5, "positive whole number"],
    [40_001, "exceeds the 40000 cents remaining"],
  ])("refuses %s cents", (amount, message) => {
    expect(() => allocateReversal([base(25_000), rv(15_000)], amount)).toThrow(message);
  });

  it("converts numeric strings to cents without float drift", () => {
    expect(toCents("250.00")).toBe(25_000);
    expect(toCents("0.29")).toBe(29);
    expect(toCents(-19.99)).toBe(-1_999);
  });
});
