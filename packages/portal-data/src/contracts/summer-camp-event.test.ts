import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import {
  assertValidEventDates,
  assertValidMaxAttendees,
  assertValidSummerCampEstimatedHours,
  CONTAINER_PROCESSING_PHASES,
  CONTAINER_PROCESSING_TRANSITIONS,
  REQUIRED_SKILLS,
  RSVP_STATUS_TRANSITIONS,
  RSVP_STATUSES,
  SUMMER_CAMP_TASK_CATEGORIES,
  TASK_SIGNUP_STATUSES,
  TASK_SIGNUP_TRANSITIONS,
} from "./summer-camp";

describe("Event Validation", () => {
  describe("assertValidEventDates", () => {
    it("accepts valid date range", () => {
      expect(() => assertValidEventDates("2025-06-01", "2025-06-03")).not.toThrow();
    });

    it("accepts same start and end date", () => {
      expect(() => assertValidEventDates("2025-06-01", "2025-06-01")).not.toThrow();
    });

    it("rejects end before start", () => {
      expect(() => assertValidEventDates("2025-06-03", "2025-06-01")).toThrow(ContractError);
    });

    it("rejects invalid dates", () => {
      expect(() => assertValidEventDates("invalid", "2025-06-01")).toThrow(ContractError);
    });
  });

  describe("assertValidMaxAttendees", () => {
    it("accepts null (no limit)", () => {
      expect(() => assertValidMaxAttendees(null)).not.toThrow();
    });

    it("accepts valid values", () => {
      expect(() => assertValidMaxAttendees(20)).not.toThrow();
      expect(() => assertValidMaxAttendees(100)).not.toThrow();
    });

    it("rejects zero or negative", () => {
      expect(() => assertValidMaxAttendees(0)).toThrow(ContractError);
      expect(() => assertValidMaxAttendees(-1)).toThrow(ContractError);
    });

    it("rejects unreasonably high", () => {
      expect(() => assertValidMaxAttendees(101)).toThrow(ContractError);
    });

    it("rejects non-integers", () => {
      expect(() => assertValidMaxAttendees(20.5)).toThrow(ContractError);
    });
  });

  describe("assertValidSummerCampEstimatedHours", () => {
    it("accepts null", () => {
      expect(() => assertValidSummerCampEstimatedHours(null)).not.toThrow();
    });

    it("accepts valid hours", () => {
      expect(() => assertValidSummerCampEstimatedHours(2)).not.toThrow();
      expect(() => assertValidSummerCampEstimatedHours(8)).not.toThrow();
    });

    it("rejects zero or negative", () => {
      expect(() => assertValidSummerCampEstimatedHours(0)).toThrow(ContractError);
      expect(() => assertValidSummerCampEstimatedHours(-1)).toThrow(ContractError);
    });

    it("rejects more than 24 hours", () => {
      expect(() => assertValidSummerCampEstimatedHours(25)).toThrow(ContractError);
    });
  });
});

describe("Constants", () => {
  it("has consistent transition tables", () => {
    for (const status of RSVP_STATUSES) {
      expect(RSVP_STATUS_TRANSITIONS[status]).toBeDefined();
    }
    for (const status of TASK_SIGNUP_STATUSES) {
      expect(TASK_SIGNUP_TRANSITIONS[status]).toBeDefined();
    }
    for (const phase of CONTAINER_PROCESSING_PHASES) {
      expect(CONTAINER_PROCESSING_TRANSITIONS[phase]).toBeDefined();
    }
  });

  it("includes expected task categories", () => {
    expect(SUMMER_CAMP_TASK_CATEGORIES).toContain("inventory_count");
    expect(SUMMER_CAMP_TASK_CATEGORIES).toContain("container_unpack");
    expect(SUMMER_CAMP_TASK_CATEGORIES).toContain("container_repack");
    expect(SUMMER_CAMP_TASK_CATEGORIES).toContain("welding");
  });

  it("includes expected skills", () => {
    expect(REQUIRED_SKILLS).toContain("welding");
    expect(REQUIRED_SKILLS).toContain("power_tools");
    expect(REQUIRED_SKILLS).toContain("forklift");
    expect(REQUIRED_SKILLS).toContain("inventory_management");
  });
});
