import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import {
  assertCapacityReductionValid,
  assertHasCapacity,
  assertValidMaxOccupants,
  hasAvailableCapacity,
  OCCUPANCY_CONSTRAINTS,
} from "./shelters";

describe("Shelter Capacity Rules", () => {
  describe("assertValidMaxOccupants", () => {
    it("accepts valid occupant counts", () => {
      expect(() => assertValidMaxOccupants(1)).not.toThrow();
      expect(() => assertValidMaxOccupants(10)).not.toThrow();
      expect(() => assertValidMaxOccupants(OCCUPANCY_CONSTRAINTS.maxOccupants)).not.toThrow();
    });

    it("rejects zero occupants", () => {
      expect(() => assertValidMaxOccupants(0)).toThrow(ContractError);
    });

    it("rejects negative occupants", () => {
      expect(() => assertValidMaxOccupants(-1)).toThrow(ContractError);
    });

    it("rejects exceeding maximum", () => {
      expect(() => assertValidMaxOccupants(OCCUPANCY_CONSTRAINTS.maxOccupants + 1)).toThrow(ContractError);
    });

    it("rejects non-integers", () => {
      expect(() => assertValidMaxOccupants(1.5)).toThrow(ContractError);
    });
  });

  describe("hasAvailableCapacity", () => {
    it("returns true when under capacity", () => {
      expect(hasAvailableCapacity(0, 4)).toBe(true);
      expect(hasAvailableCapacity(3, 4)).toBe(true);
    });

    it("returns false when at capacity", () => {
      expect(hasAvailableCapacity(4, 4)).toBe(false);
    });

    it("returns false when over capacity (data error)", () => {
      expect(hasAvailableCapacity(5, 4)).toBe(false);
    });
  });

  describe("assertHasCapacity", () => {
    it("passes when under capacity", () => {
      expect(() => assertHasCapacity(2, 4)).not.toThrow();
    });

    it("throws when at capacity", () => {
      expect(() => assertHasCapacity(4, 4)).toThrow(ContractError);
    });
  });

  describe("assertCapacityReductionValid", () => {
    it("allows reduction above current occupants", () => {
      expect(() => assertCapacityReductionValid(3, 2)).not.toThrow();
    });

    it("allows keeping capacity equal to occupants", () => {
      expect(() => assertCapacityReductionValid(2, 2)).not.toThrow();
    });

    it("rejects reduction below current occupants", () => {
      expect(() => assertCapacityReductionValid(1, 2)).toThrow(ContractError);
    });
  });
});
