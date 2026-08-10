import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import {
  assertArrivalDepartureWithinEvent,
  assertValidTimeFormat,
  calculateDaysAttending,
  getAttendeesOnDate,
} from "./summer-camp";

describe("Arrival & Departure Tracking", () => {
  describe("assertArrivalDepartureWithinEvent", () => {
    it("accepts arrivals within event dates", () => {
      expect(() =>
        assertArrivalDepartureWithinEvent("2025-06-01", "2025-06-03", "2025-06-01", "2025-06-03"),
      ).not.toThrow();
    });

    it("allows 1-day early arrival", () => {
      expect(() =>
        assertArrivalDepartureWithinEvent("2025-05-31", "2025-06-03", "2025-06-01", "2025-06-03"),
      ).not.toThrow();
    });

    it("allows 1-day late departure", () => {
      expect(() =>
        assertArrivalDepartureWithinEvent("2025-06-01", "2025-06-04", "2025-06-01", "2025-06-03"),
      ).not.toThrow();
    });

    it("rejects too-early arrival", () => {
      expect(() => assertArrivalDepartureWithinEvent("2025-05-29", "2025-06-03", "2025-06-01", "2025-06-03")).toThrow(
        ContractError,
      );
    });

    it("rejects too-late departure", () => {
      expect(() => assertArrivalDepartureWithinEvent("2025-06-01", "2025-06-06", "2025-06-01", "2025-06-03")).toThrow(
        ContractError,
      );
    });

    it("rejects arrival after departure", () => {
      expect(() => assertArrivalDepartureWithinEvent("2025-06-03", "2025-06-01", "2025-06-01", "2025-06-03")).toThrow(
        ContractError,
      );
    });
  });

  describe("assertValidTimeFormat", () => {
    it("accepts null", () => {
      expect(() => assertValidTimeFormat(null)).not.toThrow();
    });

    it("accepts valid 24-hour times", () => {
      expect(() => assertValidTimeFormat("09:00")).not.toThrow();
      expect(() => assertValidTimeFormat("14:30")).not.toThrow();
      expect(() => assertValidTimeFormat("23:59")).not.toThrow();
      expect(() => assertValidTimeFormat("00:00")).not.toThrow();
    });

    it("rejects invalid formats", () => {
      expect(() => assertValidTimeFormat("9:00")).toThrow(ContractError);
      expect(() => assertValidTimeFormat("25:00")).toThrow(ContractError);
      expect(() => assertValidTimeFormat("14:60")).toThrow(ContractError);
      expect(() => assertValidTimeFormat("2pm")).toThrow(ContractError);
    });
  });

  describe("calculateDaysAttending", () => {
    it("calculates correctly for multi-day stay", () => {
      expect(calculateDaysAttending("2025-06-01", "2025-06-03")).toBe(3);
    });

    it("returns 1 for same-day arrival/departure", () => {
      expect(calculateDaysAttending("2025-06-01", "2025-06-01")).toBe(1);
    });
  });

  describe("getAttendeesOnDate", () => {
    const attendees = [
      {
        user_id: "1",
        arrival_date: "2025-06-01",
        arrival_time: null,
        departure_date: "2025-06-03",
        departure_time: null,
        needs_ride_from_airport: false,
        needs_ride_to_airport: false,
        flight_info: null,
      },
      {
        user_id: "2",
        arrival_date: "2025-06-02",
        arrival_time: null,
        departure_date: "2025-06-03",
        departure_time: null,
        needs_ride_from_airport: false,
        needs_ride_to_airport: false,
        flight_info: null,
      },
      {
        user_id: "3",
        arrival_date: "2025-06-01",
        arrival_time: null,
        departure_date: "2025-06-01",
        departure_time: null,
        needs_ride_from_airport: false,
        needs_ride_to_airport: false,
        flight_info: null,
      },
    ];

    it("returns attendees present on date", () => {
      const result = getAttendeesOnDate(attendees, "2025-06-01");
      expect(result).toHaveLength(2);
      expect(result.map((a) => a.user_id)).toContain("1");
      expect(result.map((a) => a.user_id)).toContain("3");
    });

    it("returns empty for date with no attendees", () => {
      const result = getAttendeesOnDate(attendees, "2025-06-04");
      expect(result).toHaveLength(0);
    });
  });
});
