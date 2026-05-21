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
  assertValidPodData,
  assertValidPodDescription,
  assertValidPodName,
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
  OCCUPANCY_CONSTRAINTS,
  POD_DESCRIPTION_CONSTRAINTS,
  POD_NAME_CONSTRAINTS,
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

    it("accepts partial dimensions for dimensioned types (only validates when all three are present)", () => {
      // Partial updates are legitimate — a user changing only the length
      // should not need to re-supply width and height.
      expect(() =>
        assertValidShelterUpdate("tent", {
          shelter_length_ft: 10,
          // width and height intentionally omitted
        }),
      ).not.toThrow();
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

// =============================================================================
// ADDITIONAL BRANCH COVERAGE TESTS
// =============================================================================

describe("Shelter Validation — additional branches", () => {
  describe("assertValidShelterUpdate — null name", () => {
    it("accepts null name for update", () => {
      expect(() => assertValidShelterUpdate("rv", { name: null })).not.toThrow();
    });
  });

  describe("assertValidShelterUpdate — RV null amperage/length", () => {
    it("skips validation when rv_amperage is null in update", () => {
      expect(() => assertValidShelterUpdate("rv", { rv_amperage: null })).not.toThrow();
    });

    it("skips validation when rv_length_ft is null in update", () => {
      expect(() => assertValidShelterUpdate("rv", { rv_length_ft: null })).not.toThrow();
    });

    it("skips validation when rv_amperage is undefined in update", () => {
      expect(() => assertValidShelterUpdate("rv", {})).not.toThrow();
    });
  });

  describe("assertValidShelterUpdate — non-RV type does not validate RV fields", () => {
    it("skips RV amperage validation for tent type", () => {
      // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
      expect(() => assertValidShelterUpdate("tent", { rv_amperage: 99 } as any)).not.toThrow();
    });
  });

  describe("assertValidShelterUpdate — non-dimensioned type skips dimension validation", () => {
    it("skips dimension checks for rv type", () => {
      expect(() =>
        assertValidShelterUpdate("rv", {
          shelter_length_ft: 10,
          shelter_width_ft: 8,
          shelter_height_ft: 6,
        }),
      ).not.toThrow();
    });

    it("skips dimension checks for other type", () => {
      expect(() =>
        assertValidShelterUpdate("other", {
          shelter_length_ft: 10,
        }),
      ).not.toThrow();
    });
  });

  describe("assertValidShelterUpdate — 'other' type does not check description when not provided", () => {
    it("accepts 'other' update without shelter_description field", () => {
      expect(() => assertValidShelterUpdate("other", { name: "Updated" })).not.toThrow();
    });
  });

  describe("assertValidShelterUpdate — non-'other' type skips description check", () => {
    it("does not enforce description for tent update", () => {
      expect(() =>
        assertValidShelterUpdate("tent", {
          shelter_description: "",
        }),
      ).not.toThrow();
    });
  });
});

describe("assertValidAssignmentTransition — null with invalid status", () => {
  it("throws when from is null and to is invalid", () => {
    // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
    expect(() => assertValidAssignmentTransition(null, "invalid_status" as any)).toThrow(ContractError);
  });
});

describe("assertDimensionsIfRequired — additional branches", () => {
  it("rejects undefined width for dimensioned type", () => {
    expect(() => assertDimensionsIfRequired("tent", 10, undefined, 6)).toThrow(ContractError);
  });

  it("rejects undefined height for dimensioned type", () => {
    expect(() => assertDimensionsIfRequired("tent", 10, 8, undefined)).toThrow(ContractError);
  });

  it("rejects width below minimum", () => {
    expect(() => assertDimensionsIfRequired("tent", 10, SHELTER_DIMENSION_CONSTRAINTS.min - 1, 6)).toThrow(
      ContractError,
    );
  });

  it("rejects width above maximum", () => {
    expect(() => assertDimensionsIfRequired("tent", 10, SHELTER_DIMENSION_CONSTRAINTS.max + 1, 6)).toThrow(
      ContractError,
    );
  });

  it("rejects height below minimum", () => {
    expect(() => assertDimensionsIfRequired("tent", 10, 8, SHELTER_DIMENSION_CONSTRAINTS.min - 1)).toThrow(
      ContractError,
    );
  });

  it("rejects height above maximum", () => {
    expect(() => assertDimensionsIfRequired("tent", 10, 8, SHELTER_DIMENSION_CONSTRAINTS.max + 1)).toThrow(
      ContractError,
    );
  });
});

describe("assertShelterDescriptionIfOther — undefined description", () => {
  it("rejects undefined description for 'other' type", () => {
    expect(() =>
      assertValidShelterData({
        shelter_type: "other",
        max_occupants: 2,
        // shelter_description intentionally absent
      }),
    ).toThrow(ContractError);
  });
});

describe("calculateShelterStatistics — RV with non-30/non-50 amperage", () => {
  it("counts total amperage for non-standard RV amperage values", () => {
    const shelters: ShelterSummary[] = [
      { id: "1", shelter_type: "rv", max_occupants: 2, current_occupants: 1, rv_amperage: 15 },
    ];
    const stats = calculateShelterStatistics(shelters);
    expect(stats.rv_30amp_count).toBe(0);
    expect(stats.rv_50amp_count).toBe(0);
    expect(stats.total_rv_amperage).toBe(15);
  });

  it("does not count amperage for RV with null amperage", () => {
    const shelters: ShelterSummary[] = [
      { id: "1", shelter_type: "rv", max_occupants: 2, current_occupants: 1, rv_amperage: null },
    ];
    const stats = calculateShelterStatistics(shelters);
    expect(stats.rv_30amp_count).toBe(0);
    expect(stats.rv_50amp_count).toBe(0);
    expect(stats.total_rv_amperage).toBe(0);
  });

  it("does not count amperage for rv_amperage 0 (falsy)", () => {
    const shelters: ShelterSummary[] = [
      { id: "1", shelter_type: "rv", max_occupants: 2, current_occupants: 1, rv_amperage: 0 },
    ];
    const stats = calculateShelterStatistics(shelters);
    expect(stats.total_rv_amperage).toBe(0);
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

describe("error message snapshots", () => {
  it("assertValidShelterType message format", () => {
    expect(() => assertValidShelterType("motorhome")).toThrowErrorMatchingInlineSnapshot(
      `[ContractError: Contract violation (precondition): Invalid shelter type: motorhome. Must be one of: rv, shiftpod, tent, hexayurt, other, car, truck, van, trailer]`,
    );
  });

  it("assertValidMaxOccupants zero occupants message format", () => {
    expect(() => assertValidMaxOccupants(0)).toThrowErrorMatchingInlineSnapshot(
      `[ContractError: Contract violation (precondition): Max occupants must be at least 1]`,
    );
  });

  it("assertValidMaxOccupants exceeds max message format", () => {
    expect(() => assertValidMaxOccupants(21)).toThrowErrorMatchingInlineSnapshot(
      `[ContractError: Contract violation (precondition): Max occupants cannot exceed 20]`,
    );
  });

  it("assertValidRvLength too short message format", () => {
    expect(() => assertValidRvLength(5)).toThrowErrorMatchingInlineSnapshot(
      `[ContractError: Contract violation (precondition): RV length must be between 10 and 50 feet]`,
    );
  });

  it("assertValidRvLength too long message format", () => {
    expect(() => assertValidRvLength(60)).toThrowErrorMatchingInlineSnapshot(
      `[ContractError: Contract violation (precondition): RV length must be between 10 and 50 feet]`,
    );
  });

  it("assertValidMapCoordinates negative x message format", () => {
    expect(() => assertValidMapCoordinates(-1, 0)).toThrowErrorMatchingInlineSnapshot(
      `[ContractError: Contract violation (precondition): Map X coordinate must be between 0 and 1000]`,
    );
  });

  it("assertValidShelterName too long message format", () => {
    expect(() => assertValidShelterName("x".repeat(101))).toThrowErrorMatchingInlineSnapshot(
      `[ContractError: Contract violation (precondition): Shelter name is too long (max 100 characters)]`,
    );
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

describe("Pod Rules", () => {
  describe("assertValidPodName", () => {
    it("accepts a valid pod name", () => {
      expect(() => assertValidPodName("Thunder Village")).not.toThrow();
    });

    it("accepts a single character name", () => {
      expect(() => assertValidPodName("A")).not.toThrow();
    });

    it("accepts a name at the max length boundary", () => {
      expect(() => assertValidPodName("x".repeat(POD_NAME_CONSTRAINTS.maxLength))).not.toThrow();
    });

    it("rejects an empty string (blank whitespace)", () => {
      expect(() => assertValidPodName("   ")).toThrow(ContractError);
    });

    it("rejects an empty string", () => {
      expect(() => assertValidPodName("")).toThrow(ContractError);
    });

    it("rejects a name exceeding max length", () => {
      expect(() => assertValidPodName("x".repeat(POD_NAME_CONSTRAINTS.maxLength + 1))).toThrow(ContractError);
    });
  });

  describe("assertValidPodDescription", () => {
    it("accepts a valid description", () => {
      expect(() => assertValidPodDescription("A great pod with friendly people")).not.toThrow();
    });

    it("accepts null description", () => {
      expect(() => assertValidPodDescription(null)).not.toThrow();
    });

    it("accepts empty string description", () => {
      expect(() => assertValidPodDescription("")).not.toThrow();
    });

    it("accepts description at max length boundary", () => {
      expect(() => assertValidPodDescription("x".repeat(POD_DESCRIPTION_CONSTRAINTS.maxLength))).not.toThrow();
    });

    it("rejects description exceeding max length", () => {
      expect(() => assertValidPodDescription("x".repeat(POD_DESCRIPTION_CONSTRAINTS.maxLength + 1))).toThrow(
        ContractError,
      );
    });
  });

  describe("assertValidPodData", () => {
    it("accepts valid pod data with description", () => {
      expect(() =>
        assertValidPodData({
          name: "Thunder Village",
          description: "A welcoming community pod",
          year: 2025,
        }),
      ).not.toThrow();
    });

    it("accepts valid pod data without description", () => {
      expect(() =>
        assertValidPodData({
          name: "Lightning Camp",
          year: 2024,
        }),
      ).not.toThrow();
    });

    it("accepts valid pod data with null description", () => {
      expect(() =>
        assertValidPodData({
          name: "Desert Rose",
          description: null,
          year: 2023,
        }),
      ).not.toThrow();
    });

    it("rejects pod data with empty name", () => {
      expect(() =>
        assertValidPodData({
          name: "",
          year: 2025,
        }),
      ).toThrow(ContractError);
    });

    it("rejects pod data with description too long", () => {
      expect(() =>
        assertValidPodData({
          name: "My Pod",
          description: "x".repeat(POD_DESCRIPTION_CONSTRAINTS.maxLength + 1),
          year: 2025,
        }),
      ).toThrow(ContractError);
    });

    it("rejects year below minimum", () => {
      expect(() =>
        assertValidPodData({
          name: "My Pod",
          year: 2019,
        }),
      ).toThrow(ContractError);
    });

    it("rejects year above maximum", () => {
      expect(() =>
        assertValidPodData({
          name: "My Pod",
          year: 2101,
        }),
      ).toThrow(ContractError);
    });

    it("accepts boundary year 2020", () => {
      expect(() =>
        assertValidPodData({
          name: "My Pod",
          year: 2020,
        }),
      ).not.toThrow();
    });

    it("accepts boundary year 2100", () => {
      expect(() =>
        assertValidPodData({
          name: "My Pod",
          year: 2100,
        }),
      ).not.toThrow();
    });
  });
});
