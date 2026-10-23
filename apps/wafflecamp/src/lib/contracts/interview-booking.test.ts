import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import {
  assertBookingIsConfirmed,
  assertValidBookingTransition,
  INTERVIEW_BOOKING_STATUSES,
  isValidBookingTransition,
  TERMINAL_BOOKING_STATUSES,
} from "./interview-booking";

describe("Interview Booking Status State Machine", () => {
  describe("isValidBookingTransition", () => {
    it("allows confirmed → completed", () => {
      expect(isValidBookingTransition("confirmed", "completed")).toBe(true);
    });

    it("allows confirmed → cancelled", () => {
      expect(isValidBookingTransition("confirmed", "cancelled")).toBe(true);
    });

    it("allows confirmed → no_show", () => {
      expect(isValidBookingTransition("confirmed", "no_show")).toBe(true);
    });

    it("allows confirmed → expired", () => {
      expect(isValidBookingTransition("confirmed", "expired")).toBe(true);
    });

    it("rejects all transitions from terminal statuses", () => {
      for (const terminal of TERMINAL_BOOKING_STATUSES) {
        for (const next of INTERVIEW_BOOKING_STATUSES) {
          expect(isValidBookingTransition(terminal, next)).toBe(false);
        }
      }
    });

    it("rejects confirmed → confirmed (self-transition)", () => {
      expect(isValidBookingTransition("confirmed", "confirmed")).toBe(false);
    });

    it("returns false for an unknown from status (runtime guard)", () => {
      // @ts-expect-error testing the ?? false runtime fallback when from key is missing
      expect(isValidBookingTransition("unknown_status" as never, "confirmed")).toBe(false);
    });
  });

  describe("assertValidBookingTransition", () => {
    it("does not throw for valid transitions", () => {
      expect(() => assertValidBookingTransition("confirmed", "completed")).not.toThrow();
      expect(() => assertValidBookingTransition("confirmed", "cancelled")).not.toThrow();
      expect(() => assertValidBookingTransition("confirmed", "no_show")).not.toThrow();
      expect(() => assertValidBookingTransition("confirmed", "expired")).not.toThrow();
    });

    it("throws ContractError for invalid transitions from terminal statuses", () => {
      expect(() => assertValidBookingTransition("completed", "confirmed")).toThrow(ContractError);
      expect(() => assertValidBookingTransition("cancelled", "confirmed")).toThrow(ContractError);
      expect(() => assertValidBookingTransition("expired", "confirmed")).toThrow(ContractError);
    });

    it("error message identifies the invalid transition", () => {
      expect(() => assertValidBookingTransition("completed", "confirmed")).toThrow("completed → confirmed");
    });
  });

  describe("assertBookingIsConfirmed", () => {
    it("does not throw when status is confirmed", () => {
      expect(() => assertBookingIsConfirmed("confirmed")).not.toThrow();
    });

    it("throws ContractError for each terminal status", () => {
      for (const status of TERMINAL_BOOKING_STATUSES) {
        expect(() => assertBookingIsConfirmed(status)).toThrow(ContractError);
      }
    });
  });

  describe("TERMINAL_BOOKING_STATUSES", () => {
    it("includes all non-confirmed statuses", () => {
      const nonConfirmed = INTERVIEW_BOOKING_STATUSES.filter((s) => s !== "confirmed");
      expect(TERMINAL_BOOKING_STATUSES).toEqual(expect.arrayContaining(nonConfirmed));
      expect(TERMINAL_BOOKING_STATUSES).toHaveLength(nonConfirmed.length);
    });
  });
});
