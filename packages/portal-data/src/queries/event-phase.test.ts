import { describe, expect, it } from "vitest";

import { defaultEventPhaseBounds, laborDay, shiftDays } from "./event-phase";

describe("laborDay", () => {
  it("returns the first Monday of September (US Labor Day)", () => {
    expect(laborDay(2025)).toBe("2025-09-01"); // Sep 1 2025 is a Monday
    expect(laborDay(2026)).toBe("2026-09-07");
    expect(laborDay(2027)).toBe("2027-09-06");
    expect(laborDay(2024)).toBe("2024-09-02");
  });
});

describe("defaultEventPhaseBounds", () => {
  it("spans the Sunday ~8 days before Labor Day through Labor Day", () => {
    expect(defaultEventPhaseBounds(2026)).toEqual({ start: "2026-08-30", end: "2026-09-07" });
    expect(defaultEventPhaseBounds(2025)).toEqual({ start: "2025-08-24", end: "2025-09-01" });
    expect(defaultEventPhaseBounds(2027)).toEqual({ start: "2027-08-29", end: "2027-09-06" });
  });
});

describe("shiftDays", () => {
  it("adds and subtracts whole days across month boundaries", () => {
    expect(shiftDays("2026-08-30", -1)).toBe("2026-08-29");
    expect(shiftDays("2026-08-30", -5)).toBe("2026-08-25");
    expect(shiftDays("2026-09-07", 1)).toBe("2026-09-08");
    expect(shiftDays("2026-09-07", 7)).toBe("2026-09-14");
    expect(shiftDays("2026-09-01", -1)).toBe("2026-08-31");
  });

  it("throws a clear error for a malformed date", () => {
    expect(() => shiftDays("not-a-date", 1)).toThrow(/invalid date/);
  });
});
