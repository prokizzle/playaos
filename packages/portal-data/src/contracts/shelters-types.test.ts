import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import {
  assertValidShelterType,
  calculateShelterStatistics,
  DIMENSIONED_SHELTER_TYPES,
  getJoinerAssignmentDefaults,
  getOwnerAssignmentDefaults,
  getPlacementStatus,
  isDimensionedType,
  isRvType,
  isVehicleType,
  POWERED_SHELTER_TYPES,
  RV_AMPERAGE_OPTIONS,
  RV_SHELTER_TYPES,
  requiresPower,
  SHELTER_ASSIGNMENT_STATUSES,
  SHELTER_ASSIGNMENT_TRANSITIONS,
  SHELTER_TYPES,
  VEHICLE_SHELTER_TYPES,
} from "./shelters";

describe("Shelter Types", () => {
  describe("assertValidShelterType", () => {
    it("accepts valid shelter types", () => {
      for (const type of SHELTER_TYPES) {
        expect(() => assertValidShelterType(type)).not.toThrow();
      }
    });

    it("rejects invalid shelter type", () => {
      expect(() => assertValidShelterType("motorhome")).toThrow(ContractError);
      expect(() => assertValidShelterType("")).toThrow(ContractError);
    });
  });

  describe("isRvType", () => {
    it("returns true for rv", () => {
      expect(isRvType("rv")).toBe(true);
    });

    it("returns true for trailer", () => {
      expect(isRvType("trailer")).toBe(true);
    });

    it("returns false for non-rv types", () => {
      expect(isRvType("tent")).toBe(false);
      expect(isRvType("shiftpod")).toBe(false);
      expect(isRvType("hexayurt")).toBe(false);
      expect(isRvType("other")).toBe(false);
      expect(isRvType("car")).toBe(false);
      expect(isRvType("truck")).toBe(false);
      expect(isRvType("van")).toBe(false);
    });
  });

  describe("requiresPower", () => {
    it("returns true for powered shelter types", () => {
      for (const type of POWERED_SHELTER_TYPES) {
        expect(requiresPower(type)).toBe(true);
      }
    });

    it("returns false for unpowered shelter types", () => {
      expect(requiresPower("tent")).toBe(false);
      expect(requiresPower("hexayurt")).toBe(false);
    });
  });

  describe("isVehicleType", () => {
    it("returns true for vehicle types", () => {
      expect(isVehicleType("car")).toBe(true);
      expect(isVehicleType("truck")).toBe(true);
      expect(isVehicleType("van")).toBe(true);
    });

    it("returns false for non-vehicle types", () => {
      expect(isVehicleType("rv")).toBe(false);
      expect(isVehicleType("tent")).toBe(false);
      expect(isVehicleType("shiftpod")).toBe(false);
    });
  });

  describe("isDimensionedType", () => {
    it("returns true for dimensioned types", () => {
      for (const type of DIMENSIONED_SHELTER_TYPES) {
        expect(isDimensionedType(type)).toBe(true);
      }
    });

    it("returns false for non-dimensioned types", () => {
      expect(isDimensionedType("rv")).toBe(false);
      expect(isDimensionedType("other")).toBe(false);
    });
  });
});

describe("Constants", () => {
  it("SHELTER_TYPES includes expected values", () => {
    expect(SHELTER_TYPES).toContain("rv");
    expect(SHELTER_TYPES).toContain("shiftpod");
    expect(SHELTER_TYPES).toContain("tent");
    expect(SHELTER_TYPES).toContain("hexayurt");
    expect(SHELTER_TYPES).toContain("other");
    expect(SHELTER_TYPES).toContain("car");
    expect(SHELTER_TYPES).toContain("truck");
    expect(SHELTER_TYPES).toContain("van");
    expect(SHELTER_TYPES).toContain("trailer");
  });

  it("RV_SHELTER_TYPES includes rv and trailer", () => {
    expect(RV_SHELTER_TYPES).toContain("rv");
    expect(RV_SHELTER_TYPES).toContain("trailer");
    expect(RV_SHELTER_TYPES).not.toContain("tent");
  });

  it("VEHICLE_SHELTER_TYPES includes car, truck, van", () => {
    expect(VEHICLE_SHELTER_TYPES).toEqual(["car", "truck", "van"]);
  });

  it("DIMENSIONED_SHELTER_TYPES includes shiftpod, tent, hexayurt, car, truck, van", () => {
    expect(DIMENSIONED_SHELTER_TYPES).toEqual(["shiftpod", "tent", "hexayurt", "car", "truck", "van"]);
  });

  it("SHELTER_ASSIGNMENT_STATUSES includes expected values", () => {
    expect(SHELTER_ASSIGNMENT_STATUSES).toContain("pending");
    expect(SHELTER_ASSIGNMENT_STATUSES).toContain("confirmed");
    expect(SHELTER_ASSIGNMENT_STATUSES).toContain("invited");
    expect(SHELTER_ASSIGNMENT_STATUSES).toContain("declined");
  });

  it("SHELTER_ASSIGNMENT_TRANSITIONS has correct structure", () => {
    expect(SHELTER_ASSIGNMENT_TRANSITIONS.pending).toContain("confirmed");
    expect(SHELTER_ASSIGNMENT_TRANSITIONS.invited).toContain("confirmed");
    expect(SHELTER_ASSIGNMENT_TRANSITIONS.invited).toContain("declined");
    expect(SHELTER_ASSIGNMENT_TRANSITIONS.declined).toContain("invited");
    expect(SHELTER_ASSIGNMENT_TRANSITIONS.confirmed).toEqual([]);
  });

  it("RV_AMPERAGE_OPTIONS includes expected values", () => {
    expect(RV_AMPERAGE_OPTIONS).toContain(30);
    expect(RV_AMPERAGE_OPTIONS).toContain(50);
  });
});

describe("return value snapshots", () => {
  describe("shelter type classification — per type", () => {
    it("rv classification", () => {
      expect({
        isRv: isRvType("rv"),
        requiresPower: requiresPower("rv"),
        isVehicle: isVehicleType("rv"),
        isDimensioned: isDimensionedType("rv"),
      }).toMatchInlineSnapshot(`
        {
          "isDimensioned": false,
          "isRv": true,
          "isVehicle": false,
          "requiresPower": true,
        }
      `);
    });

    it("shiftpod classification", () => {
      expect({
        isRv: isRvType("shiftpod"),
        requiresPower: requiresPower("shiftpod"),
        isVehicle: isVehicleType("shiftpod"),
        isDimensioned: isDimensionedType("shiftpod"),
      }).toMatchInlineSnapshot(`
        {
          "isDimensioned": true,
          "isRv": false,
          "isVehicle": false,
          "requiresPower": true,
        }
      `);
    });

    it("tent classification", () => {
      expect({
        isRv: isRvType("tent"),
        requiresPower: requiresPower("tent"),
        isVehicle: isVehicleType("tent"),
        isDimensioned: isDimensionedType("tent"),
      }).toMatchInlineSnapshot(`
        {
          "isDimensioned": true,
          "isRv": false,
          "isVehicle": false,
          "requiresPower": false,
        }
      `);
    });

    it("hexayurt classification", () => {
      expect({
        isRv: isRvType("hexayurt"),
        requiresPower: requiresPower("hexayurt"),
        isVehicle: isVehicleType("hexayurt"),
        isDimensioned: isDimensionedType("hexayurt"),
      }).toMatchInlineSnapshot(`
        {
          "isDimensioned": true,
          "isRv": false,
          "isVehicle": false,
          "requiresPower": false,
        }
      `);
    });

    it("other classification", () => {
      expect({
        isRv: isRvType("other"),
        requiresPower: requiresPower("other"),
        isVehicle: isVehicleType("other"),
        isDimensioned: isDimensionedType("other"),
      }).toMatchInlineSnapshot(`
        {
          "isDimensioned": false,
          "isRv": false,
          "isVehicle": false,
          "requiresPower": false,
        }
      `);
    });

    it("car classification", () => {
      expect({
        isRv: isRvType("car"),
        requiresPower: requiresPower("car"),
        isVehicle: isVehicleType("car"),
        isDimensioned: isDimensionedType("car"),
      }).toMatchInlineSnapshot(`
        {
          "isDimensioned": true,
          "isRv": false,
          "isVehicle": true,
          "requiresPower": false,
        }
      `);
    });

    it("truck classification", () => {
      expect({
        isRv: isRvType("truck"),
        requiresPower: requiresPower("truck"),
        isVehicle: isVehicleType("truck"),
        isDimensioned: isDimensionedType("truck"),
      }).toMatchInlineSnapshot(`
        {
          "isDimensioned": true,
          "isRv": false,
          "isVehicle": true,
          "requiresPower": false,
        }
      `);
    });

    it("van classification", () => {
      expect({
        isRv: isRvType("van"),
        requiresPower: requiresPower("van"),
        isVehicle: isVehicleType("van"),
        isDimensioned: isDimensionedType("van"),
      }).toMatchInlineSnapshot(`
        {
          "isDimensioned": true,
          "isRv": false,
          "isVehicle": true,
          "requiresPower": false,
        }
      `);
    });

    it("trailer classification", () => {
      expect({
        isRv: isRvType("trailer"),
        requiresPower: requiresPower("trailer"),
        isVehicle: isVehicleType("trailer"),
        isDimensioned: isDimensionedType("trailer"),
      }).toMatchInlineSnapshot(`
        {
          "isDimensioned": false,
          "isRv": true,
          "isVehicle": false,
          "requiresPower": true,
        }
      `);
    });
  });

  describe("getOwnerAssignmentDefaults", () => {
    it("returns owner defaults", () => {
      expect(getOwnerAssignmentDefaults()).toMatchInlineSnapshot(`
        {
          "is_owner": true,
          "status": "confirmed",
        }
      `);
    });
  });

  describe("getJoinerAssignmentDefaults", () => {
    it("returns joiner defaults", () => {
      expect(getJoinerAssignmentDefaults()).toMatchInlineSnapshot(`
        {
          "is_owner": false,
          "status": "pending",
        }
      `);
    });
  });

  describe("getPlacementStatus", () => {
    it("placed (0, 0)", () => {
      expect(getPlacementStatus(0, 0)).toMatchInlineSnapshot(`"placed"`);
    });

    it("unplaced (null, null)", () => {
      expect(getPlacementStatus(null, null)).toMatchInlineSnapshot(`"unplaced"`);
    });

    it("unplaced (null, 5)", () => {
      expect(getPlacementStatus(null, 5)).toMatchInlineSnapshot(`"unplaced"`);
    });
  });

  describe("calculateShelterStatistics", () => {
    it("empty list", () => {
      expect(calculateShelterStatistics([])).toMatchInlineSnapshot(`
        {
          "available_spots": 0,
          "by_type": {
            "car": 0,
            "hexayurt": 0,
            "other": 0,
            "rv": 0,
            "shiftpod": 0,
            "tent": 0,
            "trailer": 0,
            "truck": 0,
            "van": 0,
          },
          "rv_30amp_count": 0,
          "rv_50amp_count": 0,
          "total_capacity": 0,
          "total_occupants": 0,
          "total_rv_amperage": 0,
          "total_shelters": 0,
        }
      `);
    });

    it("mixed shelters", () => {
      expect(
        calculateShelterStatistics([
          { id: "s1", shelter_type: "rv", max_occupants: 2, current_occupants: 1, rv_amperage: 30 },
          { id: "s2", shelter_type: "tent", max_occupants: 4, current_occupants: 3, rv_amperage: null },
          { id: "s3", shelter_type: "rv", max_occupants: 1, current_occupants: 1, rv_amperage: 50 },
        ]),
      ).toMatchInlineSnapshot(`
        {
          "available_spots": 2,
          "by_type": {
            "car": 0,
            "hexayurt": 0,
            "other": 0,
            "rv": 2,
            "shiftpod": 0,
            "tent": 1,
            "trailer": 0,
            "truck": 0,
            "van": 0,
          },
          "rv_30amp_count": 1,
          "rv_50amp_count": 1,
          "total_capacity": 7,
          "total_occupants": 5,
          "total_rv_amperage": 80,
          "total_shelters": 3,
        }
      `);
    });
  });

  describe("SHELTER_ASSIGNMENT_TRANSITIONS snapshot", () => {
    it("full state machine graph", () => {
      expect(SHELTER_ASSIGNMENT_TRANSITIONS).toMatchInlineSnapshot(`
        {
          "confirmed": [],
          "declined": [
            "invited",
          ],
          "invited": [
            "confirmed",
            "declined",
          ],
          "pending": [
            "confirmed",
          ],
        }
      `);
    });
  });
});
