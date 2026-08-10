import { describe, expect, it } from "vitest";

import { hasUnknownTravelDates, isPresentOnDate } from "./travel-dates";

describe("isPresentOnDate", () => {
  it("returns false when either date is missing", () => {
    expect(isPresentOnDate({ arrivalDate: null, departureDate: "2026-08-30" }, "2026-08-30")).toBe(false);
    expect(isPresentOnDate({ arrivalDate: "2026-08-30", departureDate: null }, "2026-08-30")).toBe(false);
  });

  it("returns true only inside the inclusive stay window", () => {
    const dates = { arrivalDate: "2026-08-28", departureDate: "2026-09-02" };
    expect(isPresentOnDate(dates, "2026-08-27")).toBe(false);
    expect(isPresentOnDate(dates, "2026-08-28")).toBe(true);
    expect(isPresentOnDate(dates, "2026-08-30")).toBe(true);
    expect(isPresentOnDate(dates, "2026-09-02")).toBe(true);
    expect(isPresentOnDate(dates, "2026-09-03")).toBe(false);
  });
});

describe("hasUnknownTravelDates", () => {
  it("detects partial or missing dates", () => {
    expect(hasUnknownTravelDates({ arrivalDate: null, departureDate: null })).toBe(true);
    expect(hasUnknownTravelDates({ arrivalDate: "2026-08-28", departureDate: null })).toBe(true);
    expect(hasUnknownTravelDates({ arrivalDate: "2026-08-28", departureDate: "2026-09-02" })).toBe(false);
  });
});
