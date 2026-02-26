import { describe, expect, it } from "vitest";

import {
  assertValidCampYearStatus,
  assertValidCampYearTransition,
  CAMP_YEAR_STATUSES,
  CAMP_YEAR_TRANSITIONS,
  canFinalize,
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
  });
});
