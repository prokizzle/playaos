import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { assertValidRvAmperage } from "./dues";
import { ContractError } from "./index";
import {
  assertCanApproveJoinRequest,
  assertCanCreateShelter,
  assertCanJoinShelter,
  assertCanLeaveShelter,
  assertCapacityReductionValid,
  assertDimensionsIfRequired,
  assertHasCapacity,
  assertIsNotOwner,
  assertIsOwner,
  assertNoRvFieldsIfNotRv,
  assertRvFieldsIfRequired,
  assertValidAssignmentStatus,
  assertValidAssignmentTransition,
  assertValidMapCoordinates,
  assertValidMaxOccupants,
  assertValidRvLength,
  assertValidShelterData,
  assertValidShelterName,
  assertValidShelterType,
  assertValidShelterUpdate,
  calculateShelterStatistics,
  DIMENSIONED_SHELTER_TYPES,
  getJoinerAssignmentDefaults,
  getOwnerAssignmentDefaults,
  getPlacementStatus,
  hasAvailableCapacity,
  isAwaitingResponse,
  isConfirmed,
  isDeclined,
  isDimensionedType,
  isInvited,
  isPendingApproval,
  isPlacedOnMap,
  isRvType,
  isValidAssignmentTransition,
  isVehicleType,
  MAP_CONSTRAINTS,
  normalizeShelterUpdateForValidation,
  OCCUPANCY_CONSTRAINTS,
  POWERED_SHELTER_TYPES,
  RV_AMPERAGE_OPTIONS,
  RV_LENGTH_CONSTRAINTS,
  RV_SHELTER_TYPES,
  requiresPower,
  SHELTER_ASSIGNMENT_STATUSES,
  SHELTER_ASSIGNMENT_TRANSITIONS,
  SHELTER_DIMENSION_CONSTRAINTS,
  SHELTER_NAME_CONSTRAINTS,
  SHELTER_TYPES,
  type ShelterSummary,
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

describe("RV Specifications", () => {
  describe("assertValidRvAmperage", () => {
    it("accepts valid amperage values", () => {
      for (const amp of RV_AMPERAGE_OPTIONS) {
        expect(() => assertValidRvAmperage(amp)).not.toThrow();
      }
    });

    it("rejects invalid amperage", () => {
      expect(() => assertValidRvAmperage(20)).toThrow(ContractError);
      expect(() => assertValidRvAmperage(40)).toThrow(ContractError);
      expect(() => assertValidRvAmperage(100)).toThrow(ContractError);
    });
  });

  describe("assertValidRvLength", () => {
    it("accepts valid lengths", () => {
      expect(() => assertValidRvLength(RV_LENGTH_CONSTRAINTS.min)).not.toThrow();
      expect(() => assertValidRvLength(RV_LENGTH_CONSTRAINTS.max)).not.toThrow();
      expect(() => assertValidRvLength(25)).not.toThrow();
    });

    it("rejects lengths below minimum", () => {
      expect(() => assertValidRvLength(RV_LENGTH_CONSTRAINTS.min - 1)).toThrow(ContractError);
      expect(() => assertValidRvLength(0)).toThrow(ContractError);
    });

    it("rejects lengths above maximum", () => {
      expect(() => assertValidRvLength(RV_LENGTH_CONSTRAINTS.max + 1)).toThrow(ContractError);
      expect(() => assertValidRvLength(100)).toThrow(ContractError);
    });
  });

  describe("assertRvFieldsIfRequired", () => {
    it("requires amperage for RV shelters", () => {
      expect(() => assertRvFieldsIfRequired("rv", null, null)).toThrow(ContractError);
      expect(() => assertRvFieldsIfRequired("rv", 30, null)).toThrow(ContractError);
    });

    it("requires amperage for trailer shelters", () => {
      expect(() => assertRvFieldsIfRequired("trailer", null, null)).toThrow(ContractError);
      expect(() => assertRvFieldsIfRequired("trailer", 30, null)).toThrow(ContractError);
    });

    it("accepts valid RV fields", () => {
      expect(() => assertRvFieldsIfRequired("rv", 30, 30)).not.toThrow();
      expect(() => assertRvFieldsIfRequired("rv", null, 50)).not.toThrow();
    });

    it("accepts valid trailer fields", () => {
      expect(() => assertRvFieldsIfRequired("trailer", 25, 30)).not.toThrow();
      expect(() => assertRvFieldsIfRequired("trailer", null, 50)).not.toThrow();
    });

    it("validates RV length if provided", () => {
      expect(() => assertRvFieldsIfRequired("rv", 5, 30)).toThrow(ContractError);
    });

    it("ignores for non-RV shelters", () => {
      expect(() => assertRvFieldsIfRequired("tent", null, null)).not.toThrow();
    });
  });

  describe("assertNoRvFieldsIfNotRv", () => {
    it("allows null RV fields for non-RV", () => {
      expect(() => assertNoRvFieldsIfNotRv("tent", null, null)).not.toThrow();
      expect(() => assertNoRvFieldsIfNotRv("shiftpod", null, null)).not.toThrow();
    });

    it("rejects RV length for non-RV", () => {
      expect(() => assertNoRvFieldsIfNotRv("tent", 30, null)).toThrow(ContractError);
    });

    it("rejects RV amperage for non-RV", () => {
      expect(() => assertNoRvFieldsIfNotRv("tent", null, 30)).toThrow(ContractError);
    });

    it("allows RV fields for RV type", () => {
      expect(() => assertNoRvFieldsIfNotRv("rv", 30, 50)).not.toThrow();
    });

    it("allows RV fields for trailer type", () => {
      expect(() => assertNoRvFieldsIfNotRv("trailer", 25, 30)).not.toThrow();
    });
  });

  describe("assertDimensionsIfRequired", () => {
    it("requires dimensions for dimensioned shelter types", () => {
      for (const type of DIMENSIONED_SHELTER_TYPES) {
        expect(() => assertDimensionsIfRequired(type, null, null, null)).toThrow(ContractError);
        expect(() => assertDimensionsIfRequired(type, 10, null, null)).toThrow(ContractError);
        expect(() => assertDimensionsIfRequired(type, 10, 8, null)).toThrow(ContractError);
      }
    });

    it("accepts valid dimensions for dimensioned types", () => {
      for (const type of DIMENSIONED_SHELTER_TYPES) {
        expect(() => assertDimensionsIfRequired(type, 10, 8, 6)).not.toThrow();
      }
    });

    it("ignores dimensions for non-dimensioned types", () => {
      expect(() => assertDimensionsIfRequired("rv", null, null, null)).not.toThrow();
      expect(() => assertDimensionsIfRequired("other", null, null, null)).not.toThrow();
    });

    it("rejects dimensions below minimum", () => {
      expect(() => assertDimensionsIfRequired("tent", SHELTER_DIMENSION_CONSTRAINTS.min - 1, 8, 6)).toThrow(
        ContractError,
      );
    });

    it("rejects dimensions above maximum", () => {
      expect(() => assertDimensionsIfRequired("tent", SHELTER_DIMENSION_CONSTRAINTS.max + 1, 8, 6)).toThrow(
        ContractError,
      );
    });
  });
});

describe("Shelter Assignment Status State Machine", () => {
  describe("assertValidAssignmentStatus", () => {
    it("accepts valid statuses", () => {
      for (const status of SHELTER_ASSIGNMENT_STATUSES) {
        expect(() => assertValidAssignmentStatus(status)).not.toThrow();
      }
    });

    it("rejects invalid status", () => {
      expect(() => assertValidAssignmentStatus("approved")).toThrow(ContractError);
      expect(() => assertValidAssignmentStatus("unknown")).toThrow(ContractError);
    });
  });

  describe("isValidAssignmentTransition", () => {
    it("allows pending to confirmed", () => {
      expect(isValidAssignmentTransition("pending", "confirmed")).toBe(true);
    });

    it("allows invited to confirmed", () => {
      expect(isValidAssignmentTransition("invited", "confirmed")).toBe(true);
    });

    it("allows invited to declined", () => {
      expect(isValidAssignmentTransition("invited", "declined")).toBe(true);
    });

    it("allows declined to invited (re-invite)", () => {
      expect(isValidAssignmentTransition("declined", "invited")).toBe(true);
    });

    it("disallows confirmed to pending", () => {
      expect(isValidAssignmentTransition("confirmed", "pending")).toBe(false);
    });

    it("disallows pending to declined", () => {
      expect(isValidAssignmentTransition("pending", "declined")).toBe(false);
    });

    it("allows same-status transitions", () => {
      expect(isValidAssignmentTransition("pending", "pending")).toBe(true);
      expect(isValidAssignmentTransition("confirmed", "confirmed")).toBe(true);
      expect(isValidAssignmentTransition("invited", "invited")).toBe(true);
      expect(isValidAssignmentTransition("declined", "declined")).toBe(true);
    });
  });

  describe("assertValidAssignmentTransition", () => {
    it("allows valid transitions", () => {
      expect(() => assertValidAssignmentTransition("pending", "confirmed")).not.toThrow();
      expect(() => assertValidAssignmentTransition("invited", "confirmed")).not.toThrow();
      expect(() => assertValidAssignmentTransition("invited", "declined")).not.toThrow();
      expect(() => assertValidAssignmentTransition("declined", "invited")).not.toThrow();
    });

    it("allows creation in any valid status", () => {
      expect(() => assertValidAssignmentTransition(null, "pending")).not.toThrow();
      expect(() => assertValidAssignmentTransition(null, "confirmed")).not.toThrow();
      expect(() => assertValidAssignmentTransition(null, "invited")).not.toThrow();
      expect(() => assertValidAssignmentTransition(null, "declined")).not.toThrow();
    });

    it("rejects invalid transitions", () => {
      expect(() => assertValidAssignmentTransition("confirmed", "pending")).toThrow(ContractError);
      expect(() => assertValidAssignmentTransition("pending", "declined")).toThrow(ContractError);
    });

    it("allows same-status transition with non-null from (early return)", () => {
      expect(() => assertValidAssignmentTransition("pending", "pending")).not.toThrow();
      expect(() => assertValidAssignmentTransition("confirmed", "confirmed")).not.toThrow();
    });
  });

  describe("status helpers", () => {
    it("isPendingApproval", () => {
      expect(isPendingApproval("pending")).toBe(true);
      expect(isPendingApproval("confirmed")).toBe(false);
    });

    it("isConfirmed", () => {
      expect(isConfirmed("confirmed")).toBe(true);
      expect(isConfirmed("pending")).toBe(false);
    });

    it("isInvited", () => {
      expect(isInvited("invited")).toBe(true);
      expect(isInvited("pending")).toBe(false);
    });

    it("isDeclined", () => {
      expect(isDeclined("declined")).toBe(true);
      expect(isDeclined("confirmed")).toBe(false);
    });

    it("isAwaitingResponse", () => {
      expect(isAwaitingResponse("pending")).toBe(true);
      expect(isAwaitingResponse("invited")).toBe(true);
      expect(isAwaitingResponse("confirmed")).toBe(false);
      expect(isAwaitingResponse("declined")).toBe(false);
    });
  });
});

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

describe("Ownership Rules", () => {
  describe("assertCanCreateShelter", () => {
    it("allows creation when no existing shelter", () => {
      expect(() => assertCanCreateShelter(null)).not.toThrow();
    });

    it("rejects when shelter exists", () => {
      expect(() =>
        assertCanCreateShelter({
          shelterId: "123",
          ownerId: "456",
          year: 2025,
        }),
      ).toThrow(ContractError);
    });
  });

  describe("assertIsOwner", () => {
    it("passes when user is owner", () => {
      expect(() => assertIsOwner("user-123", "user-123")).not.toThrow();
    });

    it("throws when user is not owner", () => {
      expect(() => assertIsOwner("user-123", "user-456")).toThrow(ContractError);
    });
  });

  describe("assertIsNotOwner", () => {
    it("passes when user is not owner", () => {
      expect(() => assertIsNotOwner(false)).not.toThrow();
    });

    it("throws when user is owner", () => {
      expect(() => assertIsNotOwner(true)).toThrow(ContractError);
    });
  });

  describe("assignment defaults", () => {
    it("owner defaults", () => {
      const defaults = getOwnerAssignmentDefaults();
      expect(defaults.is_owner).toBe(true);
      expect(defaults.status).toBe("confirmed");
    });

    it("joiner defaults", () => {
      const defaults = getJoinerAssignmentDefaults();
      expect(defaults.is_owner).toBe(false);
      expect(defaults.status).toBe("pending");
    });
  });
});

describe("Shelter Validation", () => {
  describe("assertValidShelterName", () => {
    it("accepts valid names", () => {
      expect(() => assertValidShelterName("My Shelter")).not.toThrow();
      expect(() => assertValidShelterName(null)).not.toThrow();
      expect(() => assertValidShelterName("")).not.toThrow();
    });

    it("rejects names exceeding max length", () => {
      expect(() => assertValidShelterName("x".repeat(SHELTER_NAME_CONSTRAINTS.maxLength + 1))).toThrow(ContractError);
    });
  });

  describe("assertValidShelterData", () => {
    it("accepts valid RV data", () => {
      expect(() =>
        assertValidShelterData({
          shelter_type: "rv",
          name: "My RV",
          max_occupants: 4,
          rv_length_ft: 30,
          rv_amperage: 50,
        }),
      ).not.toThrow();
    });

    it("accepts valid tent data", () => {
      expect(() =>
        assertValidShelterData({
          shelter_type: "tent",
          max_occupants: 2,
          shelter_length_ft: 10,
          shelter_width_ft: 8,
          shelter_height_ft: 5,
        }),
      ).not.toThrow();
    });

    it("accepts valid trailer data", () => {
      expect(() =>
        assertValidShelterData({
          shelter_type: "trailer",
          name: "My Travel Trailer",
          max_occupants: 4,
          rv_length_ft: 25,
          rv_amperage: 30,
        }),
      ).not.toThrow();
    });

    it("rejects trailer without amperage", () => {
      expect(() =>
        assertValidShelterData({
          shelter_type: "trailer",
          max_occupants: 2,
          rv_amperage: null,
        }),
      ).toThrow(ContractError);
    });

    it("rejects RV without amperage", () => {
      expect(() =>
        assertValidShelterData({
          shelter_type: "rv",
          max_occupants: 2,
          rv_amperage: null,
        }),
      ).toThrow(ContractError);
    });

    it("accepts valid 'other' data with description", () => {
      expect(() =>
        assertValidShelterData({
          shelter_type: "other",
          max_occupants: 2,
          shelter_description: "Custom geodesic dome",
        }),
      ).not.toThrow();
    });

    it("rejects 'other' without description", () => {
      expect(() =>
        assertValidShelterData({
          shelter_type: "other",
          max_occupants: 2,
          shelter_description: null,
        }),
      ).toThrow(ContractError);
    });

    it("rejects 'other' with empty description", () => {
      expect(() =>
        assertValidShelterData({
          shelter_type: "other",
          max_occupants: 2,
          shelter_description: "",
        }),
      ).toThrow(ContractError);
    });

    it("accepts car with dimensions", () => {
      expect(() =>
        assertValidShelterData({
          shelter_type: "car",
          max_occupants: 1,
          shelter_length_ft: 15,
          shelter_width_ft: 6,
          shelter_height_ft: 5,
        }),
      ).not.toThrow();
    });

    it("accepts truck without description", () => {
      expect(() =>
        assertValidShelterData({
          shelter_type: "truck",
          max_occupants: 1,
          shelter_length_ft: 20,
          shelter_width_ft: 7,
          shelter_height_ft: 6,
        }),
      ).not.toThrow();
    });

    it("accepts van with dimensions", () => {
      expect(() =>
        assertValidShelterData({
          shelter_type: "van",
          max_occupants: 2,
          shelter_length_ft: 18,
          shelter_width_ft: 7,
          shelter_height_ft: 7,
        }),
      ).not.toThrow();
    });

    it("rejects van without dimensions", () => {
      expect(() =>
        assertValidShelterData({
          shelter_type: "van",
          max_occupants: 2,
        }),
      ).toThrow(ContractError);
    });

    it("accepts tent with dimensions", () => {
      expect(() =>
        assertValidShelterData({
          shelter_type: "tent",
          max_occupants: 2,
          shelter_length_ft: 10,
          shelter_width_ft: 8,
          shelter_height_ft: 5,
        }),
      ).not.toThrow();
    });

    it("rejects tent without dimensions", () => {
      expect(() =>
        assertValidShelterData({
          shelter_type: "tent",
          max_occupants: 2,
        }),
      ).toThrow(ContractError);
    });
  });

  describe("assertValidShelterUpdate", () => {
    it("accepts valid RV update", () => {
      expect(() =>
        assertValidShelterUpdate("rv", {
          name: "Updated RV",
          rv_amperage: 50,
          rv_length_ft: 30,
        }),
      ).not.toThrow();
    });

    it("accepts valid trailer update", () => {
      expect(() =>
        assertValidShelterUpdate("trailer", {
          name: "Updated Trailer",
          rv_amperage: 30,
          rv_length_ft: 25,
        }),
      ).not.toThrow();
    });

    it("accepts partial update (name only)", () => {
      expect(() => assertValidShelterUpdate("rv", { name: "New Name" })).not.toThrow();
    });

    it("accepts empty update (no fields)", () => {
      expect(() => assertValidShelterUpdate("tent", {})).not.toThrow();
    });

    it("validates max_occupants when provided", () => {
      expect(() => assertValidShelterUpdate("tent", { max_occupants: 0 })).toThrow(ContractError);
    });

    it("accepts valid tent with dimensions", () => {
      expect(() =>
        assertValidShelterUpdate("tent", {
          shelter_length_ft: 10,
          shelter_width_ft: 8,
          shelter_height_ft: 5,
        }),
      ).not.toThrow();
    });

    it("rejects partial dimensions for dimensioned types", () => {
      expect(() =>
        assertValidShelterUpdate("tent", {
          shelter_length_ft: 10,
          // missing width and height triggers assertDimensionsIfRequired
        }),
      ).toThrow(ContractError);
    });

    it("accepts vehicle update with power/pumping", () => {
      expect(() =>
        assertValidShelterUpdate("van", {
          shelter_length_ft: 18,
          shelter_width_ft: 7,
          shelter_height_ft: 7,
          needs_power: true,
          needs_pumping: false,
        }),
      ).not.toThrow();
    });

    it("accepts 'other' with description", () => {
      expect(() =>
        assertValidShelterUpdate("other", {
          shelter_description: "Custom geodesic dome",
        }),
      ).not.toThrow();
    });

    it("rejects 'other' with empty description", () => {
      expect(() =>
        assertValidShelterUpdate("other", {
          shelter_description: "",
        }),
      ).toThrow(ContractError);
    });

    it("validates RV amperage value", () => {
      expect(() => assertValidShelterUpdate("rv", { rv_amperage: 99 })).toThrow(ContractError);
    });

    it("validates RV length range", () => {
      expect(() => assertValidShelterUpdate("rv", { rv_length_ft: 5 })).toThrow(ContractError);
    });

    it("validates shelter name length", () => {
      expect(() => assertValidShelterUpdate("tent", { name: "x".repeat(101) })).toThrow(ContractError);
    });

    it("rejects dimension out of range", () => {
      expect(() =>
        assertValidShelterUpdate("car", {
          shelter_length_ft: 0,
          shelter_width_ft: 5,
          shelter_height_ft: 5,
        }),
      ).toThrow(ContractError);
    });

    it("accepts null name — triggers data.name ?? null right branch (line 543)", () => {
      // null !== undefined so enters the if-block; data.name ?? null → null (right side)
      expect(() => assertValidShelterUpdate("tent", { name: null })).not.toThrow();
    });

    it("rejects null shelter_description for 'other' type — triggers ?? null right branch (line 579)", () => {
      // null !== undefined so enters the if-block; data.shelter_description ?? null → null (right side)
      // Then assertShelterDescriptionIfOther("other", null) throws because description is required
      expect(() => assertValidShelterUpdate("other", { shelter_description: null })).toThrow(ContractError);
    });

    it("with only width set — triggers shelter_length_ft and shelter_height_ft ?? null right branches (lines 570/572)", () => {
      // shelter_length_ft and shelter_height_ft are undefined → ?? null fires; assertDimensionsIfRequired throws
      expect(() => assertValidShelterUpdate("tent", { shelter_width_ft: 8 })).toThrow(ContractError);
    });

    it("with only length set — triggers shelter_width_ft and shelter_height_ft ?? null right branches (line 571/572)", () => {
      // shelter_width_ft and shelter_height_ft are undefined → ?? null fires on both
      expect(() => assertValidShelterUpdate("tent", { shelter_length_ft: 10 })).toThrow(ContractError);
    });
  });

  describe("normalizeShelterUpdateForValidation", () => {
    it("drops unchanged null dimensions for legacy dimensioned shelters", () => {
      expect(
        normalizeShelterUpdateForValidation(
          "tent",
          {
            shelter_length_ft: null,
            shelter_width_ft: null,
            shelter_height_ft: null,
            shelter_description: null,
          },
          {
            name: "Renamed Tent",
            shelter_length_ft: null,
            shelter_width_ft: null,
            shelter_height_ft: null,
          },
        ),
      ).toEqual({ name: "Renamed Tent" });
    });

    it("fills in unchanged dimensions when one dimension changes", () => {
      expect(
        normalizeShelterUpdateForValidation(
          "tent",
          {
            shelter_length_ft: 10,
            shelter_width_ft: 8,
            shelter_height_ft: 6,
            shelter_description: null,
          },
          {
            shelter_width_ft: 9,
          },
        ),
      ).toEqual({
        shelter_length_ft: 10,
        shelter_width_ft: 9,
        shelter_height_ft: 6,
      });
    });

    it("removes description from validation data when 'other' type description is unchanged", () => {
      const result = normalizeShelterUpdateForValidation(
        "other",
        {
          shelter_description: "Geodesic dome",
          shelter_length_ft: null,
          shelter_width_ft: null,
          shelter_height_ft: null,
        },
        { shelter_description: "Geodesic dome" },
      );
      expect(result).not.toHaveProperty("shelter_description");
    });

    it("keeps description in validation data when 'other' type description changes", () => {
      const result = normalizeShelterUpdateForValidation(
        "other",
        {
          shelter_description: "Old description",
          shelter_length_ft: null,
          shelter_width_ft: null,
          shelter_height_ft: null,
        },
        { shelter_description: "New description" },
      );
      expect(result.shelter_description).toBe("New description");
    });

    it("uses currentData dimension as fallback when update key is undefined", () => {
      const result = normalizeShelterUpdateForValidation(
        "tent",
        { shelter_length_ft: 10, shelter_width_ft: null, shelter_height_ft: 6, shelter_description: null },
        { shelter_width_ft: 9 },
      );
      expect(result.shelter_length_ft).toBe(10);
      expect(result.shelter_height_ft).toBe(6);
    });
  });
});

describe("Join Request Rules", () => {
  describe("assertCanJoinShelter", () => {
    it("allows join when all conditions met", () => {
      expect(() =>
        assertCanJoinShelter({
          shelterId: "123e4567-e89b-12d3-a456-426614174000",
          userId: "123e4567-e89b-12d3-a456-426614174001",
          currentOccupants: 2,
          maxOccupants: 4,
          existingAssignment: null,
        }),
      ).not.toThrow();
    });

    it("rejects when at capacity", () => {
      expect(() =>
        assertCanJoinShelter({
          shelterId: "123e4567-e89b-12d3-a456-426614174000",
          userId: "123e4567-e89b-12d3-a456-426614174001",
          currentOccupants: 4,
          maxOccupants: 4,
          existingAssignment: null,
        }),
      ).toThrow(ContractError);
    });

    it("rejects when already assigned", () => {
      expect(() =>
        assertCanJoinShelter({
          shelterId: "123e4567-e89b-12d3-a456-426614174000",
          userId: "123e4567-e89b-12d3-a456-426614174001",
          currentOccupants: 2,
          maxOccupants: 4,
          existingAssignment: { id: "assign-1", status: "confirmed" },
        }),
      ).toThrow(ContractError);
    });

    it("rejects when pending request exists", () => {
      expect(() =>
        assertCanJoinShelter({
          shelterId: "123e4567-e89b-12d3-a456-426614174000",
          userId: "123e4567-e89b-12d3-a456-426614174001",
          currentOccupants: 2,
          maxOccupants: 4,
          existingAssignment: { id: "assign-1", status: "pending" },
        }),
      ).toThrow(/pending join request/);
    });
  });

  describe("assertCanApproveJoinRequest", () => {
    it("allows approving pending assignment", () => {
      expect(() => assertCanApproveJoinRequest({ status: "pending", is_owner: false })).not.toThrow();
    });

    it("rejects approving null assignment", () => {
      expect(() => assertCanApproveJoinRequest(null)).toThrow(ContractError);
    });

    it("rejects approving owner assignment", () => {
      expect(() => assertCanApproveJoinRequest({ status: "pending", is_owner: true })).toThrow(ContractError);
    });

    it("rejects approving already confirmed", () => {
      expect(() => assertCanApproveJoinRequest({ status: "confirmed", is_owner: false })).toThrow(ContractError);
    });
  });

  describe("assertCanLeaveShelter", () => {
    it("allows non-owner to leave", () => {
      expect(() => assertCanLeaveShelter({ is_owner: false, user_id: "user-1" }, "user-1")).not.toThrow();
    });

    it("rejects null assignment", () => {
      expect(() => assertCanLeaveShelter(null, "user-1")).toThrow(ContractError);
    });

    it("rejects owner leaving", () => {
      expect(() => assertCanLeaveShelter({ is_owner: true, user_id: "user-1" }, "user-1")).toThrow(ContractError);
    });

    it("rejects leaving someone else's assignment", () => {
      expect(() => assertCanLeaveShelter({ is_owner: false, user_id: "user-1" }, "user-2")).toThrow(ContractError);
    });
  });
});

describe("Shelter Statistics", () => {
  const shelters: ShelterSummary[] = [
    { id: "1", shelter_type: "rv", max_occupants: 4, current_occupants: 2, rv_amperage: 50 },
    { id: "2", shelter_type: "rv", max_occupants: 2, current_occupants: 2, rv_amperage: 30 },
    { id: "3", shelter_type: "tent", max_occupants: 2, current_occupants: 1, rv_amperage: null },
    { id: "4", shelter_type: "shiftpod", max_occupants: 3, current_occupants: 3, rv_amperage: null },
  ];

  it("calculates totals correctly", () => {
    const stats = calculateShelterStatistics(shelters);

    expect(stats.total_shelters).toBe(4);
    expect(stats.total_capacity).toBe(11);
    expect(stats.total_occupants).toBe(8);
    expect(stats.available_spots).toBe(3);
  });

  it("counts by type correctly", () => {
    const stats = calculateShelterStatistics(shelters);

    expect(stats.by_type.rv).toBe(2);
    expect(stats.by_type.tent).toBe(1);
    expect(stats.by_type.shiftpod).toBe(1);
    expect(stats.by_type.hexayurt).toBe(0);
    expect(stats.by_type.other).toBe(0);
    expect(stats.by_type.car).toBe(0);
    expect(stats.by_type.truck).toBe(0);
    expect(stats.by_type.van).toBe(0);
    expect(stats.by_type.trailer).toBe(0);
  });

  it("counts van shelters correctly", () => {
    const withVan: ShelterSummary[] = [
      ...shelters,
      { id: "5", shelter_type: "van", max_occupants: 2, current_occupants: 1, rv_amperage: null },
    ];
    const stats = calculateShelterStatistics(withVan);
    expect(stats.by_type.van).toBe(1);
    expect(stats.total_shelters).toBe(5);
  });

  it("calculates RV amperage correctly", () => {
    const stats = calculateShelterStatistics(shelters);

    expect(stats.rv_30amp_count).toBe(1);
    expect(stats.rv_50amp_count).toBe(1);
    expect(stats.total_rv_amperage).toBe(80);
  });

  it("counts trailer amperage in RV stats", () => {
    const withTrailer: ShelterSummary[] = [
      ...shelters,
      { id: "6", shelter_type: "trailer", max_occupants: 4, current_occupants: 2, rv_amperage: 30 },
    ];
    const stats = calculateShelterStatistics(withTrailer);
    expect(stats.by_type.trailer).toBe(1);
    expect(stats.rv_30amp_count).toBe(2);
    expect(stats.total_rv_amperage).toBe(110);
  });

  it("handles empty list", () => {
    const stats = calculateShelterStatistics([]);

    expect(stats.total_shelters).toBe(0);
    expect(stats.available_spots).toBe(0);
  });

  it("skips amperage stats for RV-type shelter with null amperage", () => {
    const rvWithNoAmperage: ShelterSummary[] = [
      { id: "1", shelter_type: "rv", max_occupants: 2, current_occupants: 1, rv_amperage: null },
    ];
    const stats = calculateShelterStatistics(rvWithNoAmperage);
    expect(stats.rv_30amp_count).toBe(0);
    expect(stats.rv_50amp_count).toBe(0);
    expect(stats.total_rv_amperage).toBe(0);
  });
});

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

describe("normalizeShelterUpdateForValidation — additional branch coverage", () => {
  it("returns data unchanged for non-dimensioned shelter type (isDimensionedType false)", () => {
    const result = normalizeShelterUpdateForValidation(
      "rv", // not a dimensioned type
      { shelter_length_ft: null, shelter_width_ft: null, shelter_height_ft: null, shelter_description: null },
      { name: "My RV", rv_amperage: 50 },
    );
    expect(result).toEqual({ name: "My RV", rv_amperage: 50 });
  });

  it("does not strip shelter_description when it is not in the update payload for 'other' type", () => {
    const result = normalizeShelterUpdateForValidation(
      "other",
      { shelter_description: "A dome", shelter_length_ft: null, shelter_width_ft: null, shelter_height_ft: null },
      { max_occupants: 3 }, // shelter_description not in data → skip description logic
    );
    expect(result).toEqual({ max_occupants: 3 });
    expect(result).not.toHaveProperty("shelter_description");
  });

  it("uses null when currentData dimension is null and data key is undefined (??null right branch)", () => {
    const result = normalizeShelterUpdateForValidation(
      "tent",
      { shelter_length_ft: 10, shelter_width_ft: null, shelter_height_ft: null, shelter_description: null },
      { shelter_length_ft: 12 }, // only length changes; width and height are null in currentData
    );
    expect(result.shelter_width_ft).toBeNull(); // currentData.shelter_width_ft is null → null ?? null = null
    expect(result.shelter_height_ft).toBeNull();
  });
});

describe("calculateShelterStatistics — non-standard RV amperage", () => {
  it("skips 30amp/50amp counts for RV with non-standard amperage (hits neither if/else-if branch)", () => {
    const shelters: ShelterSummary[] = [
      { id: "1", shelter_type: "rv", max_occupants: 2, current_occupants: 1, rv_amperage: 100 },
    ];
    const stats = calculateShelterStatistics(shelters);
    expect(stats.rv_30amp_count).toBe(0);
    expect(stats.rv_50amp_count).toBe(0);
    expect(stats.total_rv_amperage).toBe(100); // still added to total
  });
});

describe("assertValidAssignmentTransition — null from with invalid to status", () => {
  it("throws ContractError when from=null and to is not a valid status", () => {
    expect(() =>
      assertValidAssignmentTransition(null, "invalid" as Parameters<typeof assertValidAssignmentTransition>[1]),
    ).toThrow(ContractError);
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

describe("property-based shelter invariants", () => {
  it("hasAvailableCapacity matches strict less-than rule", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100 }), fc.integer({ min: 1, max: 100 }), (current, max) => {
        expect(hasAvailableCapacity(current, max)).toBe(current < max);
      }),
    );
  });

  it("getPlacementStatus and isPlacedOnMap are equivalent", () => {
    fc.assert(
      fc.property(fc.option(fc.integer()), fc.option(fc.integer()), (x, y) => {
        const mapX = x ?? null;
        const mapY = y ?? null;
        const placed = isPlacedOnMap(mapX, mapY);
        expect(getPlacementStatus(mapX, mapY) === "placed").toBe(placed);
      }),
    );
  });
});
