import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import { assertValidMapCoordinates, getPlacementStatus, isPlacedOnMap, MAP_CONSTRAINTS } from "./shelters";

describe("Placement Rules", () => {
  describe("assertValidMapCoordinates", () => {
    it("accepts valid coordinates", () => {
      expect(() => assertValidMapCoordinates(0, 0)).not.toThrow();
      expect(() => assertValidMapCoordinates(500, 500)).not.toThrow();
      expect(() => assertValidMapCoordinates(MAP_CONSTRAINTS.maxX, MAP_CONSTRAINTS.maxY)).not.toThrow();
    });

    it("rejects negative coordinates", () => {
      expect(() => assertValidMapCoordinates(-1, 0)).toThrow(ContractError);
      expect(() => assertValidMapCoordinates(0, -1)).toThrow(ContractError);
    });

    it("rejects coordinates exceeding max", () => {
      expect(() => assertValidMapCoordinates(MAP_CONSTRAINTS.maxX + 1, 0)).toThrow(ContractError);
      expect(() => assertValidMapCoordinates(0, MAP_CONSTRAINTS.maxY + 1)).toThrow(ContractError);
    });
  });

  describe("isPlacedOnMap", () => {
    it("returns true when both coordinates set", () => {
      expect(isPlacedOnMap(100, 200)).toBe(true);
    });

    it("returns false when either coordinate is null", () => {
      expect(isPlacedOnMap(null, 200)).toBe(false);
      expect(isPlacedOnMap(100, null)).toBe(false);
      expect(isPlacedOnMap(null, null)).toBe(false);
    });
  });

  describe("getPlacementStatus", () => {
    it("returns placed when coordinates set", () => {
      expect(getPlacementStatus(100, 200)).toBe("placed");
    });

    it("returns unplaced when coordinates missing", () => {
      expect(getPlacementStatus(null, null)).toBe("unplaced");
    });
  });
});

describe("Placement — isPlacedOnMap partial null", () => {
  it("returns false when only mapX is provided", () => {
    expect(isPlacedOnMap(100, null)).toBe(false);
  });

  it("returns false when only mapY is provided", () => {
    expect(isPlacedOnMap(null, 200)).toBe(false);
  });
});
