import { describe, expect, it } from "vitest";

import {
  ATTENDANCE_RESPONSES,
  assertAttendanceGateSatisfied,
  assertValidAttendanceResponse,
  hasAnsweredAttendance,
  isAttending,
  isNotAttending,
  isValidAttendanceResponse,
} from "./attendance";
import { ContractError } from "./index";

describe("Attendance Response Contract", () => {
  it("ATTENDANCE_RESPONSES matches DB constraint (migration 00181)", () => {
    expect(ATTENDANCE_RESPONSES).toEqual(["attending", "not_attending", "undecided"]);
  });

  describe("isValidAttendanceResponse", () => {
    it("returns true for valid values", () => {
      for (const value of ATTENDANCE_RESPONSES) {
        expect(isValidAttendanceResponse(value)).toBe(true);
      }
    });

    it("returns false for invalid values", () => {
      for (const value of ["yes", "no", "", "ATTENDING"]) {
        expect(isValidAttendanceResponse(value)).toBe(false);
      }
    });
  });

  describe("assertValidAttendanceResponse", () => {
    it("does not throw for valid values", () => {
      for (const value of ATTENDANCE_RESPONSES) {
        expect(() => assertValidAttendanceResponse(value)).not.toThrow();
      }
    });

    it("throws ContractError for invalid values", () => {
      expect(() => assertValidAttendanceResponse("maybe")).toThrow(ContractError);
      expect(() => assertValidAttendanceResponse("")).toThrow(
        /Invalid attendance response: .+ Must be one of: attending, not_attending, undecided/,
      );
    });
  });

  describe("hasAnsweredAttendance", () => {
    it("returns true when response is any valid value", () => {
      for (const value of ATTENDANCE_RESPONSES) {
        expect(hasAnsweredAttendance(value)).toBe(true);
      }
    });

    it("returns false when response is null or undefined", () => {
      expect(hasAnsweredAttendance(null)).toBe(false);
      expect(hasAnsweredAttendance(undefined)).toBe(false);
    });
  });

  describe("assertAttendanceGateSatisfied", () => {
    it("does not throw when response is provided", () => {
      for (const value of ATTENDANCE_RESPONSES) {
        expect(() => assertAttendanceGateSatisfied(value)).not.toThrow();
      }
    });

    it("throws ContractError when response is missing", () => {
      expect(() => assertAttendanceGateSatisfied(null)).toThrow(ContractError);
      expect(() => assertAttendanceGateSatisfied(undefined)).toThrow(ContractError);
    });
  });

  describe("isAttending", () => {
    it("returns true only for 'attending'", () => {
      expect(isAttending("attending")).toBe(true);
      expect(isAttending("not_attending")).toBe(false);
      expect(isAttending("undecided")).toBe(false);
    });

    it("returns false for null or undefined", () => {
      expect(isAttending(null)).toBe(false);
      expect(isAttending(undefined)).toBe(false);
    });
  });

  describe("isNotAttending", () => {
    it("returns true only for 'not_attending'", () => {
      expect(isNotAttending("not_attending")).toBe(true);
      expect(isNotAttending("attending")).toBe(false);
      expect(isNotAttending("undecided")).toBe(false);
    });

    it("returns false for null or undefined (unanswered counts as neither)", () => {
      expect(isNotAttending(null)).toBe(false);
      expect(isNotAttending(undefined)).toBe(false);
    });

    it("is not the negation of isAttending — undecided/null are neither", () => {
      // This is the whole reason isNotAttending exists as a distinct helper.
      for (const value of ["undecided", null, undefined] as const) {
        expect(isAttending(value)).toBe(false);
        expect(isNotAttending(value)).toBe(false);
      }
    });
  });
});
