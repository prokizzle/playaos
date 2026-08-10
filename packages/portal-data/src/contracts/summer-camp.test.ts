import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import {
  assertBedConsistency,
  assertCanSealContainer,
  assertCanSignUpForTask,
  assertEventHasCapacity,
  assertItemVerified,
  assertValidContainerProcessingPhase,
  assertValidContainerProcessingTransition,
  assertValidCostPerPerson,
  assertValidEventDates,
  assertValidLodgingType,
  assertValidMaxAttendees,
  assertValidRequiredSkill,
  assertValidRequiredSkills,
  assertValidRsvpStatus,
  assertValidRsvpTransition,
  assertValidSummerCampEstimatedHours,
  assertValidSummerCampTaskCategory,
  assertValidTaskSignupStatus,
  assertValidTaskSignupTransition,
  CONTAINER_PROCESSING_PHASES,
  CONTAINER_PROCESSING_TRANSITIONS,
  calculateAmountOwed,
  calculateBalance,
  calculateQuantityDifference,
  calculateVerificationProgress,
  canSealContainer,
  canSignUpForTask,
  getMissingSkills,
  hasCapacity,
  hasQuantityDiscrepancy,
  hasRequiredSkills,
  isContainerSessionComplete,
  isInventoryTask,
  isItemVerified,
  isPaidInFull,
  isValidContainerProcessingTransition,
  isValidRsvpTransition,
  isValidTaskSignupTransition,
  LODGING_TYPES,
  lodgingHasAirbnbCost,
  lodgingRequiresBed,
  REQUIRED_SKILLS,
  RSVP_STATUS_TRANSITIONS,
  RSVP_STATUSES,
  SUMMER_CAMP_TASK_CATEGORIES,
  TASK_SIGNUP_STATUSES,
  TASK_SIGNUP_TRANSITIONS,
} from "./summer-camp";

describe("RSVP State Machine", () => {
  describe("isValidRsvpTransition", () => {
    it("allows same-state transitions", () => {
      for (const status of RSVP_STATUSES) {
        expect(isValidRsvpTransition(status, status)).toBe(true);
      }
    });

    it("allows pending -> confirmed", () => {
      expect(isValidRsvpTransition("pending", "confirmed")).toBe(true);
    });

    it("allows pending -> cancelled", () => {
      expect(isValidRsvpTransition("pending", "cancelled")).toBe(true);
    });

    it("allows confirmed -> cancelled", () => {
      expect(isValidRsvpTransition("confirmed", "cancelled")).toBe(true);
    });

    it("allows cancelled -> pending (re-RSVP)", () => {
      expect(isValidRsvpTransition("cancelled", "pending")).toBe(true);
    });

    it("blocks confirmed -> pending directly", () => {
      expect(isValidRsvpTransition("confirmed", "pending")).toBe(false);
    });
  });

  describe("assertValidRsvpTransition", () => {
    it("allows null -> any status", () => {
      for (const status of RSVP_STATUSES) {
        expect(() => assertValidRsvpTransition(null, status)).not.toThrow();
      }
    });

    it("throws for invalid transitions", () => {
      expect(() => assertValidRsvpTransition("confirmed", "pending")).toThrow(ContractError);
    });
  });

  describe("assertValidRsvpStatus", () => {
    it("accepts valid statuses", () => {
      for (const status of RSVP_STATUSES) {
        expect(() => assertValidRsvpStatus(status)).not.toThrow();
      }
    });

    it("rejects invalid status", () => {
      expect(() => assertValidRsvpStatus("attending")).toThrow(ContractError);
    });
  });
});

describe("Lodging Types", () => {
  describe("assertValidLodgingType", () => {
    it("accepts valid types", () => {
      for (const type of LODGING_TYPES) {
        expect(() => assertValidLodgingType(type)).not.toThrow();
      }
    });

    it("rejects invalid type", () => {
      expect(() => assertValidLodgingType("hotel")).toThrow(ContractError);
    });
  });

  describe("lodgingRequiresBed", () => {
    it("returns true for airbnb", () => {
      expect(lodgingRequiresBed("airbnb")).toBe(true);
    });

    it("returns false for camping and day_trip", () => {
      expect(lodgingRequiresBed("camping")).toBe(false);
      expect(lodgingRequiresBed("day_trip")).toBe(false);
    });
  });

  describe("lodgingHasAirbnbCost", () => {
    it("returns true for airbnb", () => {
      expect(lodgingHasAirbnbCost("airbnb")).toBe(true);
    });

    it("returns false for others", () => {
      expect(lodgingHasAirbnbCost("camping")).toBe(false);
      expect(lodgingHasAirbnbCost("day_trip")).toBe(false);
    });
  });

  describe("assertBedConsistency", () => {
    it("allows airbnb with bed request", () => {
      expect(() => assertBedConsistency("airbnb", true)).not.toThrow();
    });

    it("allows airbnb without bed request", () => {
      expect(() => assertBedConsistency("airbnb", false)).not.toThrow();
    });

    it("allows camping without bed request", () => {
      expect(() => assertBedConsistency("camping", false)).not.toThrow();
    });

    it("throws for camping with bed request", () => {
      expect(() => assertBedConsistency("camping", true)).toThrow(ContractError);
    });

    it("throws for day_trip with bed request", () => {
      expect(() => assertBedConsistency("day_trip", true)).toThrow(ContractError);
    });
  });
});

describe("Task Signup State Machine", () => {
  describe("isValidTaskSignupTransition", () => {
    it("allows same-state transitions", () => {
      for (const status of TASK_SIGNUP_STATUSES) {
        expect(isValidTaskSignupTransition(status, status)).toBe(true);
      }
    });

    it("allows signed_up -> completed", () => {
      expect(isValidTaskSignupTransition("signed_up", "completed")).toBe(true);
    });

    it("allows signed_up -> no_show", () => {
      expect(isValidTaskSignupTransition("signed_up", "no_show")).toBe(true);
    });

    it("allows no_show -> signed_up (re-signup)", () => {
      expect(isValidTaskSignupTransition("no_show", "signed_up")).toBe(true);
    });

    it("blocks completed -> any transition", () => {
      expect(isValidTaskSignupTransition("completed", "signed_up")).toBe(false);
      expect(isValidTaskSignupTransition("completed", "no_show")).toBe(false);
    });
  });

  describe("assertValidTaskSignupTransition", () => {
    it("allows null -> any status", () => {
      for (const status of TASK_SIGNUP_STATUSES) {
        expect(() => assertValidTaskSignupTransition(null, status)).not.toThrow();
      }
    });

    it("throws for invalid transitions", () => {
      expect(() => assertValidTaskSignupTransition("completed", "signed_up")).toThrow(ContractError);
    });
  });

  describe("assertValidTaskSignupStatus", () => {
    it("accepts valid statuses", () => {
      for (const status of TASK_SIGNUP_STATUSES) {
        expect(() => assertValidTaskSignupStatus(status)).not.toThrow();
      }
    });

    it("rejects invalid status", () => {
      expect(() => assertValidTaskSignupStatus("in_progress")).toThrow(ContractError);
    });
  });
});

describe("Summer Camp Task Categories", () => {
  describe("assertValidSummerCampTaskCategory", () => {
    it("accepts valid categories", () => {
      for (const cat of SUMMER_CAMP_TASK_CATEGORIES) {
        expect(() => assertValidSummerCampTaskCategory(cat)).not.toThrow();
      }
    });

    it("rejects invalid category", () => {
      expect(() => assertValidSummerCampTaskCategory("construction")).toThrow(ContractError);
    });
  });

  describe("isInventoryTask", () => {
    it("returns true for inventory-related categories", () => {
      expect(isInventoryTask("inventory_count")).toBe(true);
      expect(isInventoryTask("inventory_sort")).toBe(true);
      expect(isInventoryTask("inventory_repair")).toBe(true);
      expect(isInventoryTask("container_unpack")).toBe(true);
      expect(isInventoryTask("container_repack")).toBe(true);
    });

    it("returns false for non-inventory categories", () => {
      expect(isInventoryTask("welding")).toBe(false);
      expect(isInventoryTask("building")).toBe(false);
      expect(isInventoryTask("cleaning")).toBe(false);
    });
  });
});

describe("Required Skills", () => {
  describe("assertValidRequiredSkill", () => {
    it("accepts valid skills", () => {
      for (const skill of REQUIRED_SKILLS) {
        expect(() => assertValidRequiredSkill(skill)).not.toThrow();
      }
    });

    it("rejects invalid skill", () => {
      expect(() => assertValidRequiredSkill("cooking")).toThrow(ContractError);
    });
  });

  describe("assertValidRequiredSkills", () => {
    it("accepts valid skill arrays", () => {
      expect(() => assertValidRequiredSkills(["welding", "power_tools"])).not.toThrow();
      expect(() => assertValidRequiredSkills([])).not.toThrow();
    });

    it("rejects arrays with invalid skills", () => {
      expect(() => assertValidRequiredSkills(["welding", "invalid_skill"])).toThrow(ContractError);
    });
  });
});

describe("Container Processing Workflow", () => {
  describe("isValidContainerProcessingTransition", () => {
    it("follows linear flow", () => {
      expect(isValidContainerProcessingTransition("sealed", "unpacking")).toBe(true);
      expect(isValidContainerProcessingTransition("unpacking", "processing")).toBe(true);
      expect(isValidContainerProcessingTransition("processing", "repacking")).toBe(true);
      expect(isValidContainerProcessingTransition("repacking", "sealed_verified")).toBe(true);
    });

    it("allows reopening verified containers", () => {
      expect(isValidContainerProcessingTransition("sealed_verified", "unpacking")).toBe(true);
    });

    it("blocks skipping phases", () => {
      expect(isValidContainerProcessingTransition("sealed", "processing")).toBe(false);
      expect(isValidContainerProcessingTransition("unpacking", "sealed_verified")).toBe(false);
    });

    it("blocks going backwards", () => {
      expect(isValidContainerProcessingTransition("processing", "unpacking")).toBe(false);
      expect(isValidContainerProcessingTransition("repacking", "processing")).toBe(false);
    });
  });

  describe("assertValidContainerProcessingTransition", () => {
    it("allows null -> any phase", () => {
      for (const phase of CONTAINER_PROCESSING_PHASES) {
        expect(() => assertValidContainerProcessingTransition(null, phase)).not.toThrow();
      }
    });

    it("throws for invalid transitions", () => {
      expect(() => assertValidContainerProcessingTransition("sealed", "repacking")).toThrow(ContractError);
    });
  });

  describe("assertValidContainerProcessingPhase", () => {
    it("accepts valid phases", () => {
      for (const phase of CONTAINER_PROCESSING_PHASES) {
        expect(() => assertValidContainerProcessingPhase(phase)).not.toThrow();
      }
    });

    it("rejects invalid phase", () => {
      expect(() => assertValidContainerProcessingPhase("open")).toThrow(ContractError);
    });
  });
});

describe("Inventory Verification", () => {
  const verifiedItem = {
    item_id: "item-1",
    expected_quantity: 10,
    actual_quantity: 10,
    condition: "functional" as const,
    verified_by: "user-1",
    verified_at: "2025-01-01",
    notes: null,
  };

  const unverifiedItem = {
    item_id: "item-2",
    expected_quantity: 5,
    actual_quantity: null,
    condition: null,
    verified_by: null,
    verified_at: null,
    notes: null,
  };

  const discrepantItem = {
    item_id: "item-3",
    expected_quantity: 10,
    actual_quantity: 8,
    condition: "functional" as const,
    verified_by: "user-1",
    verified_at: "2025-01-01",
    notes: "2 items missing",
  };

  describe("isItemVerified", () => {
    it("returns true for verified items", () => {
      expect(isItemVerified(verifiedItem)).toBe(true);
    });

    it("returns false for unverified items", () => {
      expect(isItemVerified(unverifiedItem)).toBe(false);
    });
  });

  describe("hasQuantityDiscrepancy", () => {
    it("returns false for matching quantities", () => {
      expect(hasQuantityDiscrepancy(verifiedItem)).toBe(false);
    });

    it("returns true for mismatched quantities", () => {
      expect(hasQuantityDiscrepancy(discrepantItem)).toBe(true);
    });

    it("returns false for unverified items", () => {
      expect(hasQuantityDiscrepancy(unverifiedItem)).toBe(false);
    });
  });

  describe("calculateQuantityDifference", () => {
    it("returns 0 for matching quantities", () => {
      expect(calculateQuantityDifference(verifiedItem)).toBe(0);
    });

    it("returns negative for missing items", () => {
      expect(calculateQuantityDifference(discrepantItem)).toBe(-2);
    });

    it("returns null for unverified items", () => {
      expect(calculateQuantityDifference(unverifiedItem)).toBeNull();
    });
  });

  describe("assertItemVerified", () => {
    it("passes for verified items", () => {
      expect(() => assertItemVerified(verifiedItem)).not.toThrow();
    });

    it("throws for unverified items", () => {
      expect(() => assertItemVerified(unverifiedItem)).toThrow(ContractError);
    });
  });
});

describe("Container Session", () => {
  const completeSession = {
    container_location: "container_b1" as const,
    processing_phase: "sealed_verified" as const,
    items_total: 50,
    items_verified: 50,
    items_with_discrepancy: 2,
    started_at: "2025-01-01T09:00:00Z",
    completed_at: "2025-01-01T17:00:00Z",
  };

  const incompleteSession = {
    container_location: "container_b2" as const,
    processing_phase: "processing" as const,
    items_total: 50,
    items_verified: 30,
    items_with_discrepancy: 1,
    started_at: "2025-01-01T09:00:00Z",
    completed_at: null,
  };

  const readyToSealSession = {
    container_location: "container_b1" as const,
    processing_phase: "repacking" as const,
    items_total: 50,
    items_verified: 50,
    items_with_discrepancy: 0,
    started_at: "2025-01-01T09:00:00Z",
    completed_at: null,
  };

  describe("isContainerSessionComplete", () => {
    it("returns true for complete sessions", () => {
      expect(isContainerSessionComplete(completeSession)).toBe(true);
    });

    it("returns false for incomplete sessions", () => {
      expect(isContainerSessionComplete(incompleteSession)).toBe(false);
    });

    it("returns false if not sealed_verified", () => {
      expect(isContainerSessionComplete(readyToSealSession)).toBe(false);
    });
  });

  describe("calculateVerificationProgress", () => {
    it("returns 100 for empty containers", () => {
      const empty = { ...completeSession, items_total: 0, items_verified: 0 };
      expect(calculateVerificationProgress(empty)).toBe(100);
    });

    it("calculates percentage correctly", () => {
      expect(calculateVerificationProgress(incompleteSession)).toBe(60);
      expect(calculateVerificationProgress(completeSession)).toBe(100);
    });
  });

  describe("canSealContainer", () => {
    it("allows sealing ready containers", () => {
      expect(canSealContainer(readyToSealSession).allowed).toBe(true);
    });

    it("blocks sealing with unverified items", () => {
      const result = canSealContainer(incompleteSession);
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain("20 items");
    });

    it("blocks sealing from wrong phase", () => {
      const wrongPhase = { ...readyToSealSession, processing_phase: "processing" as const };
      const result = canSealContainer(wrongPhase);
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain("repacking");
    });
  });

  describe("assertCanSealContainer", () => {
    it("passes for ready containers", () => {
      expect(() => assertCanSealContainer(readyToSealSession)).not.toThrow();
    });

    it("throws for not-ready containers", () => {
      expect(() => assertCanSealContainer(incompleteSession)).toThrow(ContractError);
    });
  });
});

describe("Cost Calculation", () => {
  const costs = {
    airbnb_cost_per_person: 75,
    food_cost_per_person: 25,
  };

  describe("calculateAmountOwed", () => {
    it("calculates airbnb + food", () => {
      const rsvp = { lodging_type: "airbnb" as const, owes_airbnb: true, owes_food: true, amount_paid: 0 };
      expect(calculateAmountOwed(rsvp, costs)).toBe(100);
    });

    it("calculates food only for camping", () => {
      const rsvp = { lodging_type: "camping" as const, owes_airbnb: false, owes_food: true, amount_paid: 0 };
      expect(calculateAmountOwed(rsvp, costs)).toBe(25);
    });

    it("ignores airbnb flag for non-airbnb lodging", () => {
      const rsvp = { lodging_type: "camping" as const, owes_airbnb: true, owes_food: true, amount_paid: 0 };
      expect(calculateAmountOwed(rsvp, costs)).toBe(25);
    });

    it("returns 0 for day trip with no food", () => {
      const rsvp = { lodging_type: "day_trip" as const, owes_airbnb: false, owes_food: false, amount_paid: 0 };
      expect(calculateAmountOwed(rsvp, costs)).toBe(0);
    });
  });

  describe("calculateBalance", () => {
    it("returns owed - paid", () => {
      const rsvp = { lodging_type: "airbnb" as const, owes_airbnb: true, owes_food: true, amount_paid: 50 };
      expect(calculateBalance(rsvp, costs)).toBe(50);
    });

    it("returns negative for overpayment", () => {
      const rsvp = { lodging_type: "airbnb" as const, owes_airbnb: true, owes_food: true, amount_paid: 150 };
      expect(calculateBalance(rsvp, costs)).toBe(-50);
    });
  });

  describe("isPaidInFull", () => {
    it("returns true when paid >= owed", () => {
      const rsvp = { lodging_type: "airbnb" as const, owes_airbnb: true, owes_food: true, amount_paid: 100 };
      expect(isPaidInFull(rsvp, costs)).toBe(true);
    });

    it("returns true for overpayment", () => {
      const rsvp = { lodging_type: "airbnb" as const, owes_airbnb: true, owes_food: true, amount_paid: 150 };
      expect(isPaidInFull(rsvp, costs)).toBe(true);
    });

    it("returns false when balance remaining", () => {
      const rsvp = { lodging_type: "airbnb" as const, owes_airbnb: true, owes_food: true, amount_paid: 50 };
      expect(isPaidInFull(rsvp, costs)).toBe(false);
    });
  });

  describe("assertValidCostPerPerson", () => {
    it("accepts valid costs", () => {
      expect(() => assertValidCostPerPerson(0, "food")).not.toThrow();
      expect(() => assertValidCostPerPerson(100, "airbnb")).not.toThrow();
    });

    it("rejects negative costs", () => {
      expect(() => assertValidCostPerPerson(-10, "food")).toThrow(ContractError);
    });

    it("rejects unreasonably high costs", () => {
      expect(() => assertValidCostPerPerson(1001, "airbnb")).toThrow(ContractError);
    });
  });
});

describe("Attendance Tracking", () => {
  describe("hasCapacity", () => {
    it("returns true for no limit", () => {
      expect(hasCapacity(100, null)).toBe(true);
    });

    it("returns true when under limit", () => {
      expect(hasCapacity(10, 20)).toBe(true);
    });

    it("returns false when at limit", () => {
      expect(hasCapacity(20, 20)).toBe(false);
    });

    it("returns false when over limit", () => {
      expect(hasCapacity(25, 20)).toBe(false);
    });
  });

  describe("assertEventHasCapacity", () => {
    it("passes when capacity available", () => {
      expect(() => assertEventHasCapacity(10, 20)).not.toThrow();
    });

    it("throws when at capacity", () => {
      expect(() => assertEventHasCapacity(20, 20)).toThrow(ContractError);
    });
  });
});

describe("Task Signup Validation", () => {
  describe("canSignUpForTask", () => {
    it("allows signup when not already signed up and has capacity", () => {
      expect(canSignUpForTask(5, 10, false).allowed).toBe(true);
    });

    it("blocks if already signed up", () => {
      const result = canSignUpForTask(5, 10, true);
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain("Already signed up");
    });

    it("blocks if task is full", () => {
      const result = canSignUpForTask(10, 10, false);
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain("full");
    });

    it("allows signup with no max limit", () => {
      expect(canSignUpForTask(100, null, false).allowed).toBe(true);
    });
  });

  describe("assertCanSignUpForTask", () => {
    it("passes for valid signup", () => {
      expect(() => assertCanSignUpForTask(5, 10, false)).not.toThrow();
    });

    it("throws for invalid signup", () => {
      expect(() => assertCanSignUpForTask(5, 10, true)).toThrow(ContractError);
    });
  });

  describe("hasRequiredSkills", () => {
    it("returns true for no required skills", () => {
      expect(hasRequiredSkills([], [])).toBe(true);
      expect(hasRequiredSkills(["welding"], [])).toBe(true);
    });

    it("returns true when user has all required skills", () => {
      expect(hasRequiredSkills(["welding", "power_tools"], ["welding"])).toBe(true);
    });

    it("returns false when missing skills", () => {
      expect(hasRequiredSkills(["welding"], ["welding", "electrical"])).toBe(false);
    });
  });

  describe("getMissingSkills", () => {
    it("returns empty for no required skills", () => {
      expect(getMissingSkills(["welding"], [])).toEqual([]);
    });

    it("returns empty when user has all skills", () => {
      expect(getMissingSkills(["welding", "electrical"], ["welding"])).toEqual([]);
    });

    it("returns missing skills", () => {
      expect(getMissingSkills(["welding"], ["welding", "electrical", "plumbing"])).toEqual(["electrical", "plumbing"]);
    });
  });
});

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

// =============================================================================
// NEW TESTS FOR DIETARY, ARRIVAL/DEPARTURE, MEALS, SHOPPING
// =============================================================================

import {
  aggregateAllergies,
  aggregateDietaryRestrictions,
  assertArrivalDepartureWithinEvent,
  assertValidDietaryRestriction,
  assertValidFoodAllergy,
  assertValidMealType,
  assertValidShoppingCategory,
  assertValidShoppingCost,
  assertValidShoppingQuantity,
  assertValidTimeFormat,
  calculateActualShoppingCost,
  calculateDailyHeadcount,
  calculateDaysAttending,
  calculateEstimatedShoppingCost,
  calculateEventTotals,
  calculateMealHeadcount,
  calculateShoppingProgress,
  DIETARY_RESTRICTIONS,
  FOOD_ALLERGIES,
  getAttendeesOnDate,
  getIncompleteProfiles,
  getMealsWithoutCooks,
  getShoppingItemsForUser,
  getUnassignedShoppingItems,
  getUnpaidAttendees,
  getUnpurchasedShoppingItems,
  groupShoppingByAssignee,
  groupShoppingByCategory,
  hasAllergies,
  hasSevereAllergies,
  isAttendeeProfileComplete,
  isShoppingItemAssigned,
  isShoppingItemComplete,
  MEAL_TYPES,
  mealHasEnoughHelpers,
  SHOPPING_CATEGORIES,
} from "./summer-camp";

describe("Dietary Restrictions & Allergies", () => {
  describe("assertValidDietaryRestriction", () => {
    it("accepts valid restrictions", () => {
      for (const restriction of DIETARY_RESTRICTIONS) {
        expect(() => assertValidDietaryRestriction(restriction)).not.toThrow();
      }
    });

    it("rejects invalid restriction", () => {
      expect(() => assertValidDietaryRestriction("keto")).toThrow(ContractError);
    });
  });

  describe("assertValidFoodAllergy", () => {
    it("accepts valid allergies", () => {
      for (const allergy of FOOD_ALLERGIES) {
        expect(() => assertValidFoodAllergy(allergy)).not.toThrow();
      }
    });

    it("rejects invalid allergy", () => {
      expect(() => assertValidFoodAllergy("chocolate")).toThrow(ContractError);
    });
  });

  describe("hasAllergies", () => {
    it("returns true for profiles with allergies", () => {
      const profile = {
        user_id: "user-1",
        dietary_restrictions: [],
        food_allergies: ["peanuts" as const],
        allergy_severity: "severe" as const,
        dietary_notes: null,
      };
      expect(hasAllergies(profile)).toBe(true);
    });

    it("returns false for profiles without allergies", () => {
      const profile = {
        user_id: "user-1",
        dietary_restrictions: ["vegetarian" as const],
        food_allergies: [],
        allergy_severity: null,
        dietary_notes: null,
      };
      expect(hasAllergies(profile)).toBe(false);
    });
  });

  describe("hasSevereAllergies", () => {
    it("returns true for severe allergies", () => {
      const profile = {
        user_id: "user-1",
        dietary_restrictions: [],
        food_allergies: ["peanuts" as const],
        allergy_severity: "severe" as const,
        dietary_notes: null,
      };
      expect(hasSevereAllergies(profile)).toBe(true);
    });

    it("returns false for mild allergies", () => {
      const profile = {
        user_id: "user-1",
        dietary_restrictions: [],
        food_allergies: ["dairy" as const],
        allergy_severity: "mild" as const,
        dietary_notes: null,
      };
      expect(hasSevereAllergies(profile)).toBe(false);
    });
  });

  describe("aggregateDietaryRestrictions", () => {
    it("returns unique restrictions from all profiles", () => {
      const profiles = [
        {
          user_id: "1",
          dietary_restrictions: ["vegetarian" as const, "gluten_free" as const],
          food_allergies: [],
          allergy_severity: null,
          dietary_notes: null,
        },
        {
          user_id: "2",
          dietary_restrictions: ["vegan" as const, "gluten_free" as const],
          food_allergies: [],
          allergy_severity: null,
          dietary_notes: null,
        },
      ];
      const result = aggregateDietaryRestrictions(profiles);
      expect(result).toContain("vegetarian");
      expect(result).toContain("vegan");
      expect(result).toContain("gluten_free");
      expect(result).toHaveLength(3);
    });
  });

  describe("aggregateAllergies", () => {
    it("returns unique allergies from all profiles", () => {
      const profiles = [
        {
          user_id: "1",
          dietary_restrictions: [],
          food_allergies: ["peanuts" as const, "dairy" as const],
          allergy_severity: "severe" as const,
          dietary_notes: null,
        },
        {
          user_id: "2",
          dietary_restrictions: [],
          food_allergies: ["dairy" as const, "eggs" as const],
          allergy_severity: "mild" as const,
          dietary_notes: null,
        },
      ];
      const result = aggregateAllergies(profiles);
      expect(result).toContain("peanuts");
      expect(result).toContain("dairy");
      expect(result).toContain("eggs");
      expect(result).toHaveLength(3);
    });
  });
});

describe("Arrival & Departure Tracking", () => {
  describe("assertArrivalDepartureWithinEvent", () => {
    it("accepts arrivals within event dates", () => {
      expect(() =>
        assertArrivalDepartureWithinEvent("2025-06-01", "2025-06-03", "2025-06-01", "2025-06-03"),
      ).not.toThrow();
    });

    it("allows 1-day early arrival", () => {
      expect(() =>
        assertArrivalDepartureWithinEvent("2025-05-31", "2025-06-03", "2025-06-01", "2025-06-03"),
      ).not.toThrow();
    });

    it("allows 1-day late departure", () => {
      expect(() =>
        assertArrivalDepartureWithinEvent("2025-06-01", "2025-06-04", "2025-06-01", "2025-06-03"),
      ).not.toThrow();
    });

    it("rejects too-early arrival", () => {
      expect(() => assertArrivalDepartureWithinEvent("2025-05-29", "2025-06-03", "2025-06-01", "2025-06-03")).toThrow(
        ContractError,
      );
    });

    it("rejects too-late departure", () => {
      expect(() => assertArrivalDepartureWithinEvent("2025-06-01", "2025-06-06", "2025-06-01", "2025-06-03")).toThrow(
        ContractError,
      );
    });

    it("rejects arrival after departure", () => {
      expect(() => assertArrivalDepartureWithinEvent("2025-06-03", "2025-06-01", "2025-06-01", "2025-06-03")).toThrow(
        ContractError,
      );
    });
  });

  describe("assertValidTimeFormat", () => {
    it("accepts null", () => {
      expect(() => assertValidTimeFormat(null)).not.toThrow();
    });

    it("accepts valid 24-hour times", () => {
      expect(() => assertValidTimeFormat("09:00")).not.toThrow();
      expect(() => assertValidTimeFormat("14:30")).not.toThrow();
      expect(() => assertValidTimeFormat("23:59")).not.toThrow();
      expect(() => assertValidTimeFormat("00:00")).not.toThrow();
    });

    it("rejects invalid formats", () => {
      expect(() => assertValidTimeFormat("9:00")).toThrow(ContractError);
      expect(() => assertValidTimeFormat("25:00")).toThrow(ContractError);
      expect(() => assertValidTimeFormat("14:60")).toThrow(ContractError);
      expect(() => assertValidTimeFormat("2pm")).toThrow(ContractError);
    });
  });

  describe("calculateDaysAttending", () => {
    it("calculates correctly for multi-day stay", () => {
      expect(calculateDaysAttending("2025-06-01", "2025-06-03")).toBe(3);
    });

    it("returns 1 for same-day arrival/departure", () => {
      expect(calculateDaysAttending("2025-06-01", "2025-06-01")).toBe(1);
    });
  });

  describe("getAttendeesOnDate", () => {
    const attendees = [
      {
        user_id: "1",
        arrival_date: "2025-06-01",
        arrival_time: null,
        departure_date: "2025-06-03",
        departure_time: null,
        needs_ride_from_airport: false,
        needs_ride_to_airport: false,
        flight_info: null,
      },
      {
        user_id: "2",
        arrival_date: "2025-06-02",
        arrival_time: null,
        departure_date: "2025-06-03",
        departure_time: null,
        needs_ride_from_airport: false,
        needs_ride_to_airport: false,
        flight_info: null,
      },
      {
        user_id: "3",
        arrival_date: "2025-06-01",
        arrival_time: null,
        departure_date: "2025-06-01",
        departure_time: null,
        needs_ride_from_airport: false,
        needs_ride_to_airport: false,
        flight_info: null,
      },
    ];

    it("returns attendees present on date", () => {
      const result = getAttendeesOnDate(attendees, "2025-06-01");
      expect(result).toHaveLength(2);
      expect(result.map((a) => a.user_id)).toContain("1");
      expect(result.map((a) => a.user_id)).toContain("3");
    });

    it("returns empty for date with no attendees", () => {
      const result = getAttendeesOnDate(attendees, "2025-06-04");
      expect(result).toHaveLength(0);
    });
  });
});

describe("Meal Planning", () => {
  describe("assertValidMealType", () => {
    it("accepts valid meal types", () => {
      for (const meal of MEAL_TYPES) {
        expect(() => assertValidMealType(meal)).not.toThrow();
      }
    });

    it("rejects invalid meal type", () => {
      expect(() => assertValidMealType("brunch")).toThrow(ContractError);
    });
  });

  describe("calculateMealHeadcount", () => {
    const attendees = [
      {
        user_id: "1",
        arrival_date: "2025-06-01",
        arrival_time: null,
        departure_date: "2025-06-03",
        departure_time: null,
        needs_ride_from_airport: false,
        needs_ride_to_airport: false,
        flight_info: null,
      },
      {
        user_id: "2",
        arrival_date: "2025-06-01",
        arrival_time: null,
        departure_date: "2025-06-03",
        departure_time: null,
        needs_ride_from_airport: false,
        needs_ride_to_airport: false,
        flight_info: null,
      },
    ];

    it("counts RSVPs for specific meal", () => {
      const mealRsvps = [
        { user_id: "1", date: "2025-06-01", meals: ["breakfast" as const, "dinner" as const] },
        { user_id: "2", date: "2025-06-01", meals: ["dinner" as const] },
      ];
      expect(calculateMealHeadcount(attendees, mealRsvps, "2025-06-01", "breakfast")).toBe(1);
      expect(calculateMealHeadcount(attendees, mealRsvps, "2025-06-01", "dinner")).toBe(2);
    });

    it("defaults to all attendees when no RSVPs", () => {
      expect(calculateMealHeadcount(attendees, [], "2025-06-01", "breakfast")).toBe(2);
    });

    // PLA-1023: fallback is per-meal, not per-day. A breakfast RSVP must not
    // make lunch/dinner report 0 when nobody answered those meals.
    it("falls back per meal when other meals that day have RSVPs", () => {
      const mealRsvps = [{ user_id: "1", date: "2025-06-01", meals: ["breakfast" as const] }];
      expect(calculateMealHeadcount(attendees, mealRsvps, "2025-06-01", "breakfast")).toBe(1);
      expect(calculateMealHeadcount(attendees, mealRsvps, "2025-06-01", "lunch")).toBe(2);
      expect(calculateMealHeadcount(attendees, mealRsvps, "2025-06-01", "dinner")).toBe(2);
    });
  });

  describe("mealHasEnoughHelpers", () => {
    it("returns true when helpers >= needed", () => {
      const meal = {
        date: "2025-06-01",
        meal_type: "dinner" as const,
        menu_description: null,
        expected_headcount: 20,
        actual_headcount: null,
        cook_lead_id: "user-1",
        prep_helpers_needed: 3,
        prep_helpers_signed_up: 3,
        notes: null,
      };
      expect(mealHasEnoughHelpers(meal)).toBe(true);
    });

    it("returns false when helpers < needed", () => {
      const meal = {
        date: "2025-06-01",
        meal_type: "dinner" as const,
        menu_description: null,
        expected_headcount: 20,
        actual_headcount: null,
        cook_lead_id: "user-1",
        prep_helpers_needed: 3,
        prep_helpers_signed_up: 1,
        notes: null,
      };
      expect(mealHasEnoughHelpers(meal)).toBe(false);
    });
  });

  describe("getMealsWithoutCooks", () => {
    it("returns meals without cook leads", () => {
      const meals = [
        {
          date: "2025-06-01",
          meal_type: "breakfast" as const,
          menu_description: null,
          expected_headcount: 20,
          actual_headcount: null,
          cook_lead_id: null,
          prep_helpers_needed: 2,
          prep_helpers_signed_up: 0,
          notes: null,
        },
        {
          date: "2025-06-01",
          meal_type: "dinner" as const,
          menu_description: null,
          expected_headcount: 20,
          actual_headcount: null,
          cook_lead_id: "user-1",
          prep_helpers_needed: 3,
          prep_helpers_signed_up: 2,
          notes: null,
        },
      ];
      const result = getMealsWithoutCooks(meals);
      expect(result).toHaveLength(1);
      expect(result[0].meal_type).toBe("breakfast");
    });
  });
});

describe("Daily Headcount", () => {
  describe("calculateDailyHeadcount", () => {
    const attendees = [
      {
        user_id: "1",
        arrival_date: "2025-06-01",
        arrival_time: null,
        departure_date: "2025-06-03",
        departure_time: null,
        needs_ride_from_airport: false,
        needs_ride_to_airport: false,
        flight_info: null,
      },
      {
        user_id: "2",
        arrival_date: "2025-06-02",
        arrival_time: null,
        departure_date: "2025-06-03",
        departure_time: null,
        needs_ride_from_airport: false,
        needs_ride_to_airport: false,
        flight_info: null,
      },
    ];

    const profiles = [
      {
        user_id: "1",
        dietary_restrictions: ["vegetarian" as const],
        food_allergies: ["peanuts" as const],
        allergy_severity: "severe" as const,
        dietary_notes: null,
      },
      {
        user_id: "2",
        dietary_restrictions: ["vegan" as const],
        food_allergies: [],
        allergy_severity: null,
        dietary_notes: null,
      },
    ];

    it("calculates headcount correctly", () => {
      const result = calculateDailyHeadcount("2025-06-02", attendees, profiles, []);
      expect(result.total_attendees).toBe(2);
      expect(result.arrivals_today).toBe(1);
      expect(result.departures_today).toBe(0);
    });

    it("counts dietary restrictions", () => {
      const result = calculateDailyHeadcount("2025-06-02", attendees, profiles, []);
      expect(result.vegetarian_count).toBe(2); // vegan counts as vegetarian too
      expect(result.vegan_count).toBe(1);
      expect(result.allergy_count).toBe(1);
    });
  });
});

describe("Shopping List", () => {
  describe("assertValidShoppingCategory", () => {
    it("accepts valid categories", () => {
      for (const cat of SHOPPING_CATEGORIES) {
        expect(() => assertValidShoppingCategory(cat)).not.toThrow();
      }
    });

    it("rejects invalid category", () => {
      expect(() => assertValidShoppingCategory("frozen")).toThrow(ContractError);
    });
  });

  describe("assertValidShoppingQuantity", () => {
    it("accepts valid quantities", () => {
      expect(() => assertValidShoppingQuantity(1)).not.toThrow();
      expect(() => assertValidShoppingQuantity(100)).not.toThrow();
    });

    it("rejects zero or negative", () => {
      expect(() => assertValidShoppingQuantity(0)).toThrow(ContractError);
      expect(() => assertValidShoppingQuantity(-1)).toThrow(ContractError);
    });

    it("rejects unreasonably high", () => {
      expect(() => assertValidShoppingQuantity(1001)).toThrow(ContractError);
    });
  });

  describe("assertValidShoppingCost", () => {
    it("accepts null", () => {
      expect(() => assertValidShoppingCost(null)).not.toThrow();
    });

    it("accepts valid costs", () => {
      expect(() => assertValidShoppingCost(0)).not.toThrow();
      expect(() => assertValidShoppingCost(500)).not.toThrow();
    });

    it("rejects negative", () => {
      expect(() => assertValidShoppingCost(-10)).toThrow(ContractError);
    });

    it("rejects unreasonably high", () => {
      expect(() => assertValidShoppingCost(10001)).toThrow(ContractError);
    });
  });

  const createShoppingItem = (overrides = {}): import("./summer-camp").ShoppingListItem => ({
    id: "item-1",
    event_id: "event-1",
    name: "Eggs",
    category: "dairy",
    quantity_needed: 12,
    unit: "dozen",
    quantity_purchased: 0,
    estimated_cost: 5,
    actual_cost: null,
    assigned_to: null,
    purchased: false,
    purchase_location: null,
    notes: null,
    for_meal_date: null,
    for_meal_type: null,
    ...overrides,
  });

  describe("isShoppingItemAssigned", () => {
    it("returns true when assigned", () => {
      const item = createShoppingItem({ assigned_to: "user-1" });
      expect(isShoppingItemAssigned(item)).toBe(true);
    });

    it("returns false when not assigned", () => {
      const item = createShoppingItem();
      expect(isShoppingItemAssigned(item)).toBe(false);
    });
  });

  describe("isShoppingItemComplete", () => {
    it("returns true when purchased and quantity met", () => {
      const item = createShoppingItem({ purchased: true, quantity_purchased: 12 });
      expect(isShoppingItemComplete(item)).toBe(true);
    });

    it("returns false when not purchased", () => {
      const item = createShoppingItem({ purchased: false, quantity_purchased: 12 });
      expect(isShoppingItemComplete(item)).toBe(false);
    });

    it("returns false when quantity not met", () => {
      const item = createShoppingItem({ purchased: true, quantity_purchased: 6 });
      expect(isShoppingItemComplete(item)).toBe(false);
    });
  });

  describe("calculateShoppingProgress", () => {
    it("returns 100 for empty list", () => {
      expect(calculateShoppingProgress([])).toBe(100);
    });

    it("calculates percentage correctly", () => {
      const items = [
        createShoppingItem({ id: "1", purchased: true, quantity_purchased: 12 }),
        createShoppingItem({ id: "2", purchased: false }),
        createShoppingItem({ id: "3", purchased: false }),
        createShoppingItem({ id: "4", purchased: true, quantity_purchased: 12 }),
      ];
      expect(calculateShoppingProgress(items)).toBe(50);
    });
  });

  describe("calculateEstimatedShoppingCost", () => {
    it("sums estimated costs", () => {
      const items = [
        createShoppingItem({ estimated_cost: 10 }),
        createShoppingItem({ estimated_cost: 20 }),
        createShoppingItem({ estimated_cost: null }),
      ];
      expect(calculateEstimatedShoppingCost(items)).toBe(30);
    });
  });

  describe("calculateActualShoppingCost", () => {
    it("sums actual costs", () => {
      const items = [
        createShoppingItem({ actual_cost: 12 }),
        createShoppingItem({ actual_cost: 25 }),
        createShoppingItem({ actual_cost: null }),
      ];
      expect(calculateActualShoppingCost(items)).toBe(37);
    });
  });

  describe("getShoppingItemsForUser", () => {
    it("returns items assigned to user", () => {
      const items = [
        createShoppingItem({ id: "1", assigned_to: "user-1" }),
        createShoppingItem({ id: "2", assigned_to: "user-2" }),
        createShoppingItem({ id: "3", assigned_to: "user-1" }),
      ];
      const result = getShoppingItemsForUser(items, "user-1");
      expect(result).toHaveLength(2);
    });
  });

  describe("getUnassignedShoppingItems", () => {
    it("returns unassigned items", () => {
      const items = [
        createShoppingItem({ id: "1", assigned_to: "user-1" }),
        createShoppingItem({ id: "2", assigned_to: null }),
        createShoppingItem({ id: "3", assigned_to: null }),
      ];
      const result = getUnassignedShoppingItems(items);
      expect(result).toHaveLength(2);
    });
  });

  describe("getUnpurchasedShoppingItems", () => {
    it("returns unpurchased items", () => {
      const items = [
        createShoppingItem({ id: "1", purchased: true }),
        createShoppingItem({ id: "2", purchased: false }),
        createShoppingItem({ id: "3", purchased: false }),
      ];
      const result = getUnpurchasedShoppingItems(items);
      expect(result).toHaveLength(2);
    });
  });

  describe("groupShoppingByCategory", () => {
    it("groups items by category", () => {
      const items = [
        createShoppingItem({ id: "1", category: "produce" }),
        createShoppingItem({ id: "2", category: "dairy" }),
        createShoppingItem({ id: "3", category: "produce" }),
      ];
      const result = groupShoppingByCategory(items);
      expect(result.produce).toHaveLength(2);
      expect(result.dairy).toHaveLength(1);
      expect(result.meat_protein).toHaveLength(0);
    });
  });

  describe("groupShoppingByAssignee", () => {
    it("groups items by assignee", () => {
      const items = [
        createShoppingItem({ id: "1", assigned_to: "user-1" }),
        createShoppingItem({ id: "2", assigned_to: null }),
        createShoppingItem({ id: "3", assigned_to: "user-1" }),
      ];
      const result = groupShoppingByAssignee(items);
      expect(result.get("user-1")).toHaveLength(2);
      expect(result.get(null)).toHaveLength(1);
    });
  });
});

describe("Attendee Summary", () => {
  const createAttendeeSummary = (overrides = {}): import("./summer-camp").AttendeeSummary => ({
    user_id: "user-1",
    name: "Test User",
    rsvp_status: "confirmed",
    lodging_type: "airbnb",
    arrival_date: "2025-06-01",
    departure_date: "2025-06-03",
    dietary_restrictions: [],
    food_allergies: [],
    tasks_signed_up: 2,
    tasks_completed: 1,
    shopping_items_assigned: 3,
    shopping_items_purchased: 2,
    amount_owed: 100,
    amount_paid: 50,
    ...overrides,
  });

  describe("isAttendeeProfileComplete", () => {
    it("returns true for complete profile", () => {
      const attendee = createAttendeeSummary();
      expect(isAttendeeProfileComplete(attendee)).toBe(true);
    });

    it("returns false for missing arrival date", () => {
      const attendee = createAttendeeSummary({ arrival_date: null });
      expect(isAttendeeProfileComplete(attendee)).toBe(false);
    });

    it("returns false for pending RSVP", () => {
      const attendee = createAttendeeSummary({ rsvp_status: "pending" as const });
      expect(isAttendeeProfileComplete(attendee)).toBe(false);
    });
  });

  describe("getIncompleteProfiles", () => {
    it("returns confirmed attendees with incomplete profiles", () => {
      const attendees = [
        createAttendeeSummary({ user_id: "1" }),
        createAttendeeSummary({ user_id: "2", arrival_date: null }),
        createAttendeeSummary({ user_id: "3", rsvp_status: "pending" as const }),
      ];
      const result = getIncompleteProfiles(attendees);
      expect(result).toHaveLength(1);
      expect(result[0].user_id).toBe("2");
    });
  });

  describe("getUnpaidAttendees", () => {
    it("returns confirmed attendees who owe money", () => {
      const attendees = [
        createAttendeeSummary({ user_id: "1", amount_owed: 100, amount_paid: 100 }),
        createAttendeeSummary({ user_id: "2", amount_owed: 100, amount_paid: 50 }),
        createAttendeeSummary({ user_id: "3", rsvp_status: "pending" as const, amount_owed: 100, amount_paid: 0 }),
      ];
      const result = getUnpaidAttendees(attendees);
      expect(result).toHaveLength(1);
      expect(result[0].user_id).toBe("2");
    });
  });

  describe("calculateEventTotals", () => {
    it("calculates event totals correctly", () => {
      const attendees = [
        createAttendeeSummary({
          user_id: "1",
          amount_owed: 100,
          amount_paid: 100,
          tasks_completed: 2,
          shopping_items_purchased: 3,
        }),
        createAttendeeSummary({
          user_id: "2",
          amount_owed: 100,
          amount_paid: 50,
          tasks_completed: 1,
          shopping_items_purchased: 2,
        }),
        createAttendeeSummary({ user_id: "3", rsvp_status: "pending" as const }),
      ];
      const result = calculateEventTotals(attendees);
      expect(result.total_confirmed).toBe(2);
      expect(result.total_pending).toBe(1);
      expect(result.total_amount_owed).toBe(300);
      expect(result.total_amount_paid).toBe(200);
      expect(result.total_tasks_completed).toBe(4);
      expect(result.total_shopping_purchased).toBe(7);
    });
  });
});

// =============================================================================
// ADDITIONAL BRANCH COVERAGE TESTS
// =============================================================================

import { type ContainerSession, getMealDietaryConflicts } from "./summer-camp";

describe("RSVP Transition — same-state early return", () => {
  it("allows same-state RSVP transition (from === to)", () => {
    expect(() => assertValidRsvpTransition("pending", "pending")).not.toThrow();
    expect(() => assertValidRsvpTransition("confirmed", "confirmed")).not.toThrow();
    expect(() => assertValidRsvpTransition("cancelled", "cancelled")).not.toThrow();
  });
});

describe("Task Signup Transition — same-state early return", () => {
  it("allows same-state task signup transition (from === to)", () => {
    expect(() => assertValidTaskSignupTransition("signed_up", "signed_up")).not.toThrow();
    expect(() => assertValidTaskSignupTransition("completed", "completed")).not.toThrow();
  });
});

describe("Container Processing Transition — same-state early return", () => {
  it("allows same-state container processing transition (from === to)", () => {
    expect(() => assertValidContainerProcessingTransition("sealed", "sealed")).not.toThrow();
    expect(() => assertValidContainerProcessingTransition("sealed_verified", "sealed_verified")).not.toThrow();
  });
});

describe("calculateMealHeadcount — additional branches", () => {
  const attendees = [
    {
      user_id: "1",
      arrival_date: "2025-06-01",
      arrival_time: null,
      departure_date: "2025-06-03",
      departure_time: null,
      needs_ride_from_airport: false,
      needs_ride_to_airport: false,
      flight_info: null,
    },
    {
      user_id: "2",
      arrival_date: "2025-06-01",
      arrival_time: null,
      departure_date: "2025-06-03",
      departure_time: null,
      needs_ride_from_airport: false,
      needs_ride_to_airport: false,
      flight_info: null,
    },
  ];

  it("falls back to present attendees when this meal has no RSVPs (even if other meals that day do)", () => {
    const mealRsvps = [{ user_id: "1", date: "2025-06-01", meals: ["dinner" as const] }];
    // dinner has RSVPs; breakfast does not → per-meal fallback (PLA-1023)
    expect(calculateMealHeadcount(attendees, mealRsvps, "2025-06-01", "breakfast")).toBe(2);
    expect(calculateMealHeadcount(attendees, mealRsvps, "2025-06-01", "dinner")).toBe(1);
  });

  it("excludes non-present users from RSVP count", () => {
    const mealRsvps = [
      { user_id: "1", date: "2025-06-01", meals: ["breakfast" as const] },
      { user_id: "absent-user", date: "2025-06-01", meals: ["breakfast" as const] },
    ];
    // absent-user is not in attendees list so should not be counted
    expect(calculateMealHeadcount(attendees, mealRsvps, "2025-06-01", "breakfast")).toBe(1);
  });

  it("returns 0 for date with RSVPs but for a different date", () => {
    const mealRsvps = [{ user_id: "1", date: "2025-06-02", meals: ["breakfast" as const] }];
    // RSVPs exist but not for 2025-06-01
    expect(calculateMealHeadcount(attendees, mealRsvps, "2025-06-01", "breakfast")).toBe(2);
  });
});

describe("calculateDailyHeadcount — with specific meal RSVPs", () => {
  const attendees = [
    {
      user_id: "1",
      arrival_date: "2025-06-01",
      arrival_time: null,
      departure_date: "2025-06-03",
      departure_time: null,
      needs_ride_from_airport: false,
      needs_ride_to_airport: false,
      flight_info: null,
    },
  ];

  const profiles = [
    {
      user_id: "1",
      dietary_restrictions: ["gluten_free" as const],
      food_allergies: [],
      allergy_severity: null,
      dietary_notes: null,
    },
  ];

  it("uses specific RSVPs when present for the date", () => {
    const mealRsvps = [{ user_id: "1", date: "2025-06-02", meals: ["breakfast" as const, "lunch" as const] }];
    const result = calculateDailyHeadcount("2025-06-02", attendees, profiles, mealRsvps);
    expect(result.breakfast_count).toBe(1);
    expect(result.lunch_count).toBe(1);
    // dinner has no RSVPs → per-meal fallback to present attendees (PLA-1023)
    expect(result.dinner_count).toBe(1);
    expect(result.gluten_free_count).toBe(1);
  });
});

describe("isAttendeeProfileComplete — missing departure_date", () => {
  it("returns false when departure_date is null", () => {
    const attendee: import("./summer-camp").AttendeeSummary = {
      user_id: "user-1",
      name: "Test",
      rsvp_status: "confirmed",
      lodging_type: "airbnb",
      arrival_date: "2025-06-01",
      departure_date: null,
      dietary_restrictions: [],
      food_allergies: [],
      tasks_signed_up: 0,
      tasks_completed: 0,
      shopping_items_assigned: 0,
      shopping_items_purchased: 0,
      amount_owed: 0,
      amount_paid: 0,
    };
    expect(isAttendeeProfileComplete(attendee)).toBe(false);
  });
});

describe("hasSevereAllergies — edge cases", () => {
  it("returns false when severity is severe but no allergies listed", () => {
    const profile = {
      user_id: "1",
      dietary_restrictions: [],
      food_allergies: [] as import("./summer-camp").FoodAllergy[],
      allergy_severity: "severe" as const,
      dietary_notes: null,
    };
    expect(hasSevereAllergies(profile)).toBe(false);
  });

  it("returns false when allergies present but severity is null", () => {
    const profile = {
      user_id: "1",
      dietary_restrictions: [],
      food_allergies: ["peanuts" as const],
      allergy_severity: null,
      dietary_notes: null,
    };
    expect(hasSevereAllergies(profile)).toBe(false);
  });
});

describe("canSealContainer — items verified but wrong phase", () => {
  it("rejects sealing when all items verified but phase is not repacking", () => {
    const session: ContainerSession = {
      container_location: "container_b1",
      processing_phase: "processing",
      items_total: 5,
      items_verified: 5,
      items_with_discrepancy: 0,
      started_at: "2025-06-01",
      completed_at: null,
    };
    const result = canSealContainer(session);
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("repacking");
  });
});

describe("isContainerSessionComplete — additional branches", () => {
  it("returns false when all items verified but phase is not sealed_verified", () => {
    const session: ContainerSession = {
      container_location: "container_b1",
      processing_phase: "repacking",
      items_total: 5,
      items_verified: 5,
      items_with_discrepancy: 0,
      started_at: "2025-06-01",
      completed_at: null,
    };
    expect(isContainerSessionComplete(session)).toBe(false);
  });

  it("returns false when phase is sealed_verified but items not all verified", () => {
    const session: ContainerSession = {
      container_location: "container_b1",
      processing_phase: "sealed_verified",
      items_total: 5,
      items_verified: 3,
      items_with_discrepancy: 0,
      started_at: "2025-06-01",
      completed_at: null,
    };
    expect(isContainerSessionComplete(session)).toBe(false);
  });
});

describe("isItemVerified — additional branches", () => {
  it("returns false when actual_quantity is set but verified_by is null", () => {
    const item = {
      item_id: "item-1",
      expected_quantity: 10,
      actual_quantity: 10,
      condition: null,
      verified_by: null,
      verified_at: null,
      notes: null,
    };
    expect(isItemVerified(item)).toBe(false);
  });

  it("returns false when verified_by is set but actual_quantity is null", () => {
    const item = {
      item_id: "item-1",
      expected_quantity: 10,
      actual_quantity: null,
      condition: null,
      verified_by: "user-1",
      verified_at: null,
      notes: null,
    };
    expect(isItemVerified(item)).toBe(false);
  });
});

describe("getMealDietaryConflicts", () => {
  it("returns restrictions not accommodated by the meal", () => {
    const profiles = [
      {
        user_id: "1",
        dietary_restrictions: ["vegetarian" as const, "gluten_free" as const],
        food_allergies: [],
        allergy_severity: null,
        dietary_notes: null,
      },
    ];
    const meal = {
      date: "2025-06-01",
      meal_type: "dinner" as const,
      menu_description: null,
      expected_headcount: 10,
      actual_headcount: null,
      cook_lead_id: "user-1",
      prep_helpers_needed: 2,
      prep_helpers_signed_up: 2,
      notes: null,
    };
    const conflicts = getMealDietaryConflicts(meal, profiles, ["vegetarian"]);
    expect(conflicts).toContain("gluten_free");
    expect(conflicts).not.toContain("vegetarian");
  });
});

describe("calculateAmountOwed — edge cases", () => {
  const costs = { airbnb_cost_per_person: 200, food_cost_per_person: 50 };

  it("returns 0 when not airbnb and no food", () => {
    const rsvp = { lodging_type: "camping" as const, owes_airbnb: true, owes_food: false, amount_paid: 0 };
    expect(calculateAmountOwed(rsvp, costs)).toBe(0);
  });

  it("includes only food when camping and owes food", () => {
    const rsvp = { lodging_type: "camping" as const, owes_airbnb: true, owes_food: true, amount_paid: 0 };
    expect(calculateAmountOwed(rsvp, costs)).toBe(50);
  });

  it("returns 0 when owes_airbnb is false even for airbnb lodging", () => {
    const rsvp = { lodging_type: "airbnb" as const, owes_airbnb: false, owes_food: false, amount_paid: 0 };
    expect(calculateAmountOwed(rsvp, costs)).toBe(0);
  });
});

// =============================================================================
// BRANCH COVERAGE: valid non-same-state transitions and same-state returns
// =============================================================================

describe("assertValidRsvpTransition — valid non-same-state transition", () => {
  it("does not throw for a valid transition that is not same-state", () => {
    // Exercises the false branch of `if (!isValidRsvpTransition(from, to))`
    expect(() => assertValidRsvpTransition("pending", "confirmed")).not.toThrow();
    expect(() => assertValidRsvpTransition("confirmed", "cancelled")).not.toThrow();
    expect(() => assertValidRsvpTransition("cancelled", "pending")).not.toThrow();
  });
});

describe("assertValidTaskSignupTransition — valid non-same-state transition", () => {
  it("does not throw for a valid task signup transition that is not same-state", () => {
    // Exercises the false branch of `if (!isValidTaskSignupTransition(from, to))`
    expect(() => assertValidTaskSignupTransition("signed_up", "completed")).not.toThrow();
    expect(() => assertValidTaskSignupTransition("signed_up", "no_show")).not.toThrow();
    expect(() => assertValidTaskSignupTransition("no_show", "signed_up")).not.toThrow();
  });
});

describe("isValidContainerProcessingTransition — same-state returns true", () => {
  it("returns true for same-state container processing transitions", () => {
    // Exercises the `if (from === to) return true` branch
    for (const phase of CONTAINER_PROCESSING_PHASES) {
      expect(isValidContainerProcessingTransition(phase, phase)).toBe(true);
    }
  });
});

describe("assertValidContainerProcessingTransition — valid non-same-state transition", () => {
  it("does not throw for a valid non-same-state container processing transition", () => {
    // Exercises the false branch of `if (!isValidContainerProcessingTransition(from, to))`
    expect(() => assertValidContainerProcessingTransition("sealed", "unpacking")).not.toThrow();
    expect(() => assertValidContainerProcessingTransition("unpacking", "processing")).not.toThrow();
    expect(() => assertValidContainerProcessingTransition("processing", "repacking")).not.toThrow();
    expect(() => assertValidContainerProcessingTransition("repacking", "sealed_verified")).not.toThrow();
  });
});
