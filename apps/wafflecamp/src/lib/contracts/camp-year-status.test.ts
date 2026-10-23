import { describe, expect, it } from "vitest";

import {
  assertValidCampYearStatus,
  assertValidCampYearTransition,
  CAMP_YEAR_CLONE_ON_ROLLOVER,
  CAMP_YEAR_GLOBAL_CARRY_OVER,
  CAMP_YEAR_RESET_ON_ROLLOVER,
  CAMP_YEAR_STATUSES,
  CAMP_YEAR_TRANSITIONS,
  canFinalize,
  describeCampYearTransitionError,
  isFinalized,
  isMutable,
  isValidCampYearTransition,
} from "./camp-year-status";
import { ContractError } from "./index";

describe("Camp Year Status State Machine", () => {
  describe("CAMP_YEAR_STATUSES", () => {
    it("has expected values matching DB constraint (migration 00109)", () => {
      expect(CAMP_YEAR_STATUSES).toEqual(["planning", "active", "finalized"]);
    });
  });

  describe("CAMP_YEAR_TRANSITIONS", () => {
    it("allows planning -> active", () => {
      expect(CAMP_YEAR_TRANSITIONS.planning).toContain("active");
    });

    it("allows active -> finalized", () => {
      expect(CAMP_YEAR_TRANSITIONS.active).toContain("finalized");
    });

    it("finalized is terminal", () => {
      expect(CAMP_YEAR_TRANSITIONS.finalized).toEqual([]);
    });

    it("does not allow skipping active (planning -> finalized)", () => {
      expect(CAMP_YEAR_TRANSITIONS.planning).not.toContain("finalized");
    });
  });

  describe("assertValidCampYearStatus", () => {
    it("accepts valid statuses", () => {
      for (const status of CAMP_YEAR_STATUSES) {
        expect(() => assertValidCampYearStatus(status)).not.toThrow();
      }
    });

    it("rejects invalid status", () => {
      expect(() => assertValidCampYearStatus("draft")).toThrow(ContractError);
      expect(() => assertValidCampYearStatus("cancelled")).toThrow(ContractError);
    });
  });

  describe("isValidCampYearTransition", () => {
    it("allows planning -> active", () => {
      expect(isValidCampYearTransition("planning", "active")).toBe(true);
    });

    it("allows active -> finalized", () => {
      expect(isValidCampYearTransition("active", "finalized")).toBe(true);
    });

    it("allows same-status transitions", () => {
      expect(isValidCampYearTransition("planning", "planning")).toBe(true);
      expect(isValidCampYearTransition("active", "active")).toBe(true);
      expect(isValidCampYearTransition("finalized", "finalized")).toBe(true);
    });

    it("disallows backward transitions", () => {
      expect(isValidCampYearTransition("active", "planning")).toBe(false);
      expect(isValidCampYearTransition("finalized", "active")).toBe(false);
      expect(isValidCampYearTransition("finalized", "planning")).toBe(false);
    });

    it("disallows skipping active", () => {
      expect(isValidCampYearTransition("planning", "finalized")).toBe(false);
    });
  });

  describe("assertValidCampYearTransition", () => {
    it("allows valid transitions", () => {
      expect(() => assertValidCampYearTransition("planning", "active")).not.toThrow();
      expect(() => assertValidCampYearTransition("active", "finalized")).not.toThrow();
    });

    it("throws on invalid transitions", () => {
      expect(() => assertValidCampYearTransition("planning", "finalized")).toThrow(ContractError);
      expect(() => assertValidCampYearTransition("finalized", "planning")).toThrow(ContractError);
    });

    it("allows same-status no-op transition (line 56 from === to branch)", () => {
      expect(() => assertValidCampYearTransition("planning", "planning")).not.toThrow();
      expect(() => assertValidCampYearTransition("active", "active")).not.toThrow();
    });
  });

  describe("helper functions", () => {
    it("canFinalize returns true only for active", () => {
      expect(canFinalize("active")).toBe(true);
      expect(canFinalize("planning")).toBe(false);
      expect(canFinalize("finalized")).toBe(false);
    });

    it("isFinalized returns true only for finalized", () => {
      expect(isFinalized("finalized")).toBe(true);
      expect(isFinalized("planning")).toBe(false);
      expect(isFinalized("active")).toBe(false);
    });

    it("isMutable returns true for planning and active", () => {
      expect(isMutable("planning")).toBe(true);
      expect(isMutable("active")).toBe(true);
      expect(isMutable("finalized")).toBe(false);
    });

    it("documents rollover carry-over/reset/clone contract", () => {
      expect(CAMP_YEAR_GLOBAL_CARRY_OVER).toEqual(["profiles"]);
      expect(CAMP_YEAR_RESET_ON_ROLLOVER).toEqual(["member_camp_years", "shift_signups", "shelter_assignments"]);
      expect(CAMP_YEAR_CLONE_ON_ROLLOVER).toEqual(["important_dates"]);
    });

    it("provides clear transition error text", () => {
      expect(describeCampYearTransitionError("planning", "finalized", 2026)).toContain("must be active");
      expect(describeCampYearTransitionError("active", "planning", 2026)).toContain("must be closed");
    });

    it("returns generic error for other invalid transitions (line 73 default branch)", () => {
      // active → finalized skips both if conditions: to≠"planning", and (to="finalized" but from≠"planning")
      const msg = describeCampYearTransitionError("active", "finalized", 2026);
      expect(msg).toContain("Cannot move year 2026");
      expect(msg).toContain("active");
      expect(msg).toContain("finalized");
    });
  });
});
