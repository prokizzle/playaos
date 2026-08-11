import { describe, expect, it } from "vitest";

import { hasUnknownTravelDates, isPresentOnDate } from "./travel-dates";

describe("isPresentOnDate", () => {
  it("returns false when either date is missing", () => {
    expect(isPresentOnDate({ arrivalDate: null, departureDate: "2026-08-30" }, "2026-08-30")).toBe(false);
    expect(isPresentOnDate({ arrivalDate: "2026-08-30", departureDate: null }, "2026-08-30")).toBe(false);
  });

  it("accepts snake_case Supabase row fields", () => {
    expect(isPresentOnDate({ arrival_date: "2026-08-28", departure_date: "2026-09-02" }, "2026-08-30")).toBe(true);
    expect(isPresentOnDate({ arrival_date: "2026-08-28", departure_date: null }, "2026-08-30")).toBe(false);
  });

  it("returns true only inside the inclusive stay window", () => {
    const dates = { arrivalDate: "2026-08-28", departureDate: "2026-09-02" };
    expect(isPresentOnDate(dates, "2026-08-27")).toBe(false);
    expect(isPresentOnDate(dates, "2026-08-28")).toBe(true);
    expect(isPresentOnDate(dates, "2026-08-30")).toBe(true);
    expect(isPresentOnDate(dates, "2026-09-02")).toBe(true);
    expect(isPresentOnDate(dates, "2026-09-03")).toBe(false);
  });

  it("does not count unknown-date attendees on every camp day (PR #1747 regression)", () => {
    const unknownDates = { arrivalDate: null, departureDate: null };
    for (const day of ["2026-08-25", "2026-08-28", "2026-09-01", "2026-09-10"]) {
      expect(isPresentOnDate(unknownDates, day)).toBe(false);
    }
  });
});

describe("hasUnknownTravelDates", () => {
  it("detects partial or missing dates", () => {
    expect(hasUnknownTravelDates({ arrivalDate: null, departureDate: null })).toBe(true);
    expect(hasUnknownTravelDates({ arrivalDate: "2026-08-28", departureDate: null })).toBe(true);
    expect(hasUnknownTravelDates({ arrivalDate: "2026-08-28", departureDate: "2026-09-02" })).toBe(false);
  });

  it("accepts snake_case Supabase row fields", () => {
    expect(hasUnknownTravelDates({ arrival_date: "2026-08-28", departure_date: null })).toBe(true);
    expect(hasUnknownTravelDates({ arrival_date: "2026-08-28", departure_date: "2026-09-02" })).toBe(false);
  });
});
