import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import {
  assertBikeNotRetired,
  assertCheckoutPreconditions,
  assertRentalNotTerminal,
  assertReturnPreconditions,
  assertTransactionConsistency,
  assertValidBikeStatus,
  assertValidBikeStatusTransition,
  assertValidCategory,
  assertValidCondition,
  assertValidConditionTransition,
  assertValidDepositAmount,
  assertValidDepositStatus,
  assertValidInventoryPackingPriority,
  assertValidLocation,
  assertValidQuantity,
  assertValidRentalStatus,
  assertValidRentalStatusTransition,
  assertValidTransactionType,
  assertValidUnitCost,
  BIKE_STATUS_TRANSITIONS,
  BIKE_STATUSES,
  calculateQuantityToBuy,
  canCancelRental,
  canCheckoutRental,
  canRentBike,
  canReturnRental,
  getNextBikeStatuses,
  getNextRentalStatuses,
  INVENTORY_CATEGORIES,
  INVENTORY_CONDITION_TRANSITIONS,
  INVENTORY_CONDITIONS,
  INVENTORY_LOCATIONS,
  INVENTORY_TRANSACTION_TYPES,
  isValidBikeStatusTransition,
  isValidConditionTransition,
  isValidRentalStatusTransition,
  RENTAL_STATUS_TRANSITIONS,
  RENTAL_STATUSES,
  shouldBeOnShoppingList,
} from "./inventory";

describe("Inventory Item Condition State Machine", () => {
  describe("isValidConditionTransition", () => {
    it("allows same-state transitions", () => {
      for (const condition of INVENTORY_CONDITIONS) {
        expect(isValidConditionTransition(condition, condition)).toBe(true);
      }
    });

    it("allows functional -> any degraded state", () => {
      expect(isValidConditionTransition("functional", "needs_repair")).toBe(true);
      expect(isValidConditionTransition("functional", "inaccurate")).toBe(true);
      expect(isValidConditionTransition("functional", "broken")).toBe(true);
    });

    it("blocks broken -> functional directly", () => {
      expect(isValidConditionTransition("broken", "functional")).toBe(false);
    });

    it("allows broken -> needs_repair", () => {
      expect(isValidConditionTransition("broken", "needs_repair")).toBe(true);
    });

    it("allows needs_repair -> functional", () => {
      expect(isValidConditionTransition("needs_repair", "functional")).toBe(true);
    });
  });

  describe("assertValidConditionTransition", () => {
    it("allows null -> any condition", () => {
      for (const condition of INVENTORY_CONDITIONS) {
        expect(() => assertValidConditionTransition(null, condition)).not.toThrow();
      }
    });

    it("throws for broken -> functional", () => {
      expect(() => assertValidConditionTransition("broken", "functional")).toThrow(ContractError);
    });
  });
});

describe("Inventory Validators", () => {
  describe("assertValidCategory", () => {
    it("accepts valid categories", () => {
      for (const cat of INVENTORY_CATEGORIES) {
        expect(() => assertValidCategory(cat)).not.toThrow();
      }
    });

    it("rejects invalid category", () => {
      expect(() => assertValidCategory("invalid")).toThrow(ContractError);
    });
  });

  describe("assertValidLocation", () => {
    it("accepts valid locations", () => {
      for (const loc of INVENTORY_LOCATIONS) {
        expect(() => assertValidLocation(loc)).not.toThrow();
      }
    });

    it("rejects invalid location", () => {
      expect(() => assertValidLocation("garage")).toThrow(ContractError);
    });
  });

  describe("assertValidCondition", () => {
    it("accepts valid conditions", () => {
      for (const cond of INVENTORY_CONDITIONS) {
        expect(() => assertValidCondition(cond)).not.toThrow();
      }
    });

    it("rejects invalid condition", () => {
      expect(() => assertValidCondition("damaged")).toThrow(ContractError);
    });
  });

  describe("assertValidTransactionType", () => {
    it("accepts valid transaction types", () => {
      for (const type of INVENTORY_TRANSACTION_TYPES) {
        expect(() => assertValidTransactionType(type)).not.toThrow();
      }
    });

    it("rejects invalid type", () => {
      expect(() => assertValidTransactionType("transfer")).toThrow(ContractError);
    });
  });

  describe("assertValidQuantity", () => {
    it("accepts zero", () => {
      expect(() => assertValidQuantity(0)).not.toThrow();
    });

    it("accepts positive integers", () => {
      expect(() => assertValidQuantity(100)).not.toThrow();
    });

    it("rejects negative values", () => {
      expect(() => assertValidQuantity(-1)).toThrow(ContractError);
    });

    it("rejects non-integers", () => {
      expect(() => assertValidQuantity(1.5)).toThrow(ContractError);
    });
  });

  describe("assertValidInventoryPackingPriority", () => {
    it("accepts valid range", () => {
      expect(() => assertValidInventoryPackingPriority(1)).not.toThrow();
      expect(() => assertValidInventoryPackingPriority(50)).not.toThrow();
      expect(() => assertValidInventoryPackingPriority(100)).not.toThrow();
    });

    it("rejects out of range", () => {
      expect(() => assertValidInventoryPackingPriority(0)).toThrow(ContractError);
      expect(() => assertValidInventoryPackingPriority(101)).toThrow(ContractError);
    });
  });

  describe("assertValidUnitCost", () => {
    it("accepts null", () => {
      expect(() => assertValidUnitCost(null)).not.toThrow();
    });

    it("accepts positive values", () => {
      expect(() => assertValidUnitCost(9.99)).not.toThrow();
    });

    it("accepts zero", () => {
      expect(() => assertValidUnitCost(0)).not.toThrow();
    });

    it("rejects negative values", () => {
      expect(() => assertValidUnitCost(-5)).toThrow(ContractError);
    });
  });
});

describe("Transaction Consistency", () => {
  describe("assertTransactionConsistency", () => {
    it("validates check_in increases quantity", () => {
      expect(() => assertTransactionConsistency(10, 15, 5, "check_in")).not.toThrow();
    });

    it("validates check_out decreases quantity", () => {
      expect(() => assertTransactionConsistency(10, 7, 3, "check_out")).not.toThrow();
    });

    it("validates purchase increases quantity", () => {
      expect(() => assertTransactionConsistency(0, 20, 20, "purchase")).not.toThrow();
    });

    it("validates loss decreases quantity", () => {
      expect(() => assertTransactionConsistency(10, 8, 2, "loss")).not.toThrow();
    });

    it("validates adjustment can go either way", () => {
      expect(() => assertTransactionConsistency(10, 15, 5, "adjustment")).not.toThrow();
      expect(() => assertTransactionConsistency(10, 5, 5, "adjustment")).not.toThrow();
    });

    it("throws if check_in decreases quantity", () => {
      expect(() => assertTransactionConsistency(10, 8, 2, "check_in")).toThrow(ContractError);
    });

    it("throws if check_out increases quantity", () => {
      expect(() => assertTransactionConsistency(10, 12, 2, "check_out")).toThrow(ContractError);
    });

    it("throws if quantity mismatch", () => {
      expect(() => assertTransactionConsistency(10, 15, 10, "check_in")).toThrow(ContractError);
    });
  });
});

describe("Shopping List Logic", () => {
  describe("shouldBeOnShoppingList", () => {
    it("returns true when need_to_purchase and quantity deficit", () => {
      expect(
        shouldBeOnShoppingList({
          need_to_purchase: true,
          quantity_on_hand: 5,
          quantity_needed: 10,
        }),
      ).toBe(true);
    });

    it("returns false when need_to_purchase is false", () => {
      expect(
        shouldBeOnShoppingList({
          need_to_purchase: false,
          quantity_on_hand: 5,
          quantity_needed: 10,
        }),
      ).toBe(false);
    });

    it("returns false when quantity_needed is null", () => {
      expect(
        shouldBeOnShoppingList({
          need_to_purchase: true,
          quantity_on_hand: 5,
          quantity_needed: null,
        }),
      ).toBe(false);
    });

    it("returns false when quantity_on_hand >= quantity_needed", () => {
      expect(
        shouldBeOnShoppingList({
          need_to_purchase: true,
          quantity_on_hand: 10,
          quantity_needed: 10,
        }),
      ).toBe(false);
    });

    it("returns false when item is broken", () => {
      expect(
        shouldBeOnShoppingList({
          need_to_purchase: true,
          quantity_on_hand: 5,
          quantity_needed: 10,
          condition_status: "broken",
        }),
      ).toBe(false);
    });
  });

  describe("calculateQuantityToBuy", () => {
    it("calculates deficit", () => {
      expect(calculateQuantityToBuy(5, 10)).toBe(5);
    });

    it("returns 0 when no deficit", () => {
      expect(calculateQuantityToBuy(10, 10)).toBe(0);
      expect(calculateQuantityToBuy(15, 10)).toBe(0);
    });

    it("returns 0 when quantity_needed is null", () => {
      expect(calculateQuantityToBuy(5, null)).toBe(0);
    });
  });
});

describe("Bike Inventory State Machine", () => {
  describe("isValidBikeStatusTransition", () => {
    it("allows same-state transitions", () => {
      for (const status of BIKE_STATUSES) {
        expect(isValidBikeStatusTransition(status, status)).toBe(true);
      }
    });

    it("allows available -> rented", () => {
      expect(isValidBikeStatusTransition("available", "rented")).toBe(true);
    });

    it("allows rented -> available (return)", () => {
      expect(isValidBikeStatusTransition("rented", "available")).toBe(true);
    });

    it("allows any non-terminal -> maintenance", () => {
      expect(isValidBikeStatusTransition("available", "maintenance")).toBe(true);
      expect(isValidBikeStatusTransition("rented", "maintenance")).toBe(true);
    });

    it("blocks transitions from retired", () => {
      expect(isValidBikeStatusTransition("retired", "available")).toBe(false);
      expect(isValidBikeStatusTransition("retired", "maintenance")).toBe(false);
    });

    it("allows maintenance -> retired", () => {
      expect(isValidBikeStatusTransition("maintenance", "retired")).toBe(true);
    });
  });

  describe("assertValidBikeStatusTransition", () => {
    it("allows null -> any status", () => {
      for (const status of BIKE_STATUSES) {
        expect(() => assertValidBikeStatusTransition(null, status)).not.toThrow();
      }
    });

    it("throws for retired -> available", () => {
      expect(() => assertValidBikeStatusTransition("retired", "available")).toThrow(ContractError);
    });
  });

  describe("assertBikeNotRetired", () => {
    it("allows non-retired statuses", () => {
      expect(() => assertBikeNotRetired("available")).not.toThrow();
      expect(() => assertBikeNotRetired("rented")).not.toThrow();
      expect(() => assertBikeNotRetired("maintenance")).not.toThrow();
      expect(() => assertBikeNotRetired(null)).not.toThrow();
    });

    it("throws for retired", () => {
      expect(() => assertBikeNotRetired("retired")).toThrow(ContractError);
    });
  });

  describe("assertValidBikeStatus", () => {
    it("accepts valid statuses", () => {
      for (const status of BIKE_STATUSES) {
        expect(() => assertValidBikeStatus(status)).not.toThrow();
      }
    });

    it("rejects invalid status", () => {
      expect(() => assertValidBikeStatus("broken")).toThrow(ContractError);
    });
  });

  describe("canRentBike", () => {
    it("allows renting available bikes", () => {
      expect(canRentBike("available")).toEqual({ allowed: true });
    });

    it("blocks renting non-available bikes", () => {
      expect(canRentBike("rented").allowed).toBe(false);
      expect(canRentBike("maintenance").allowed).toBe(false);
      expect(canRentBike("retired").allowed).toBe(false);
    });
  });

  describe("getNextBikeStatuses", () => {
    it("returns correct transitions", () => {
      expect(getNextBikeStatuses("available")).toEqual(["rented", "maintenance", "retired"]);
      expect(getNextBikeStatuses("retired")).toEqual([]);
    });
  });
});

describe("Bike Rental State Machine", () => {
  describe("isValidRentalStatusTransition", () => {
    it("follows the happy path", () => {
      expect(isValidRentalStatusTransition("pending_waiver", "pending_payment")).toBe(true);
      expect(isValidRentalStatusTransition("pending_payment", "reserved")).toBe(true);
      expect(isValidRentalStatusTransition("reserved", "checked_out")).toBe(true);
      expect(isValidRentalStatusTransition("checked_out", "returned")).toBe(true);
    });

    it("allows cancellation from early stages", () => {
      expect(isValidRentalStatusTransition("pending_waiver", "cancelled")).toBe(true);
      expect(isValidRentalStatusTransition("pending_payment", "cancelled")).toBe(true);
      expect(isValidRentalStatusTransition("reserved", "cancelled")).toBe(true);
    });

    it("blocks cancellation after checkout", () => {
      expect(isValidRentalStatusTransition("checked_out", "cancelled")).toBe(false);
    });

    it("blocks transitions from terminal states", () => {
      expect(isValidRentalStatusTransition("returned", "available")).toBe(false);
      expect(isValidRentalStatusTransition("cancelled", "pending_waiver")).toBe(false);
    });

    it("blocks skipping steps", () => {
      expect(isValidRentalStatusTransition("pending_waiver", "checked_out")).toBe(false);
      expect(isValidRentalStatusTransition("pending_payment", "checked_out")).toBe(false);
    });
  });

  describe("assertValidRentalStatusTransition", () => {
    it("allows null -> any status", () => {
      for (const status of RENTAL_STATUSES) {
        expect(() => assertValidRentalStatusTransition(null, status)).not.toThrow();
      }
    });

    it("throws for invalid transitions", () => {
      expect(() => assertValidRentalStatusTransition("pending_waiver", "checked_out")).toThrow(ContractError);
    });
  });

  describe("assertRentalNotTerminal", () => {
    it("allows non-terminal statuses", () => {
      expect(() => assertRentalNotTerminal("pending_waiver")).not.toThrow();
      expect(() => assertRentalNotTerminal("checked_out")).not.toThrow();
      expect(() => assertRentalNotTerminal(null)).not.toThrow();
    });

    it("throws for terminal statuses", () => {
      expect(() => assertRentalNotTerminal("returned")).toThrow(ContractError);
      expect(() => assertRentalNotTerminal("cancelled")).toThrow(ContractError);
    });
  });

  describe("assertValidRentalStatus", () => {
    it("accepts valid statuses", () => {
      for (const status of RENTAL_STATUSES) {
        expect(() => assertValidRentalStatus(status)).not.toThrow();
      }
    });

    it("rejects invalid status", () => {
      expect(() => assertValidRentalStatus("active")).toThrow(ContractError);
    });
  });

  describe("assertValidDepositStatus", () => {
    it("accepts valid statuses", () => {
      expect(() => assertValidDepositStatus("pending")).not.toThrow();
      expect(() => assertValidDepositStatus("refunded")).not.toThrow();
      expect(() => assertValidDepositStatus("forfeited")).not.toThrow();
    });

    it("rejects invalid status", () => {
      expect(() => assertValidDepositStatus("paid")).toThrow(ContractError);
    });
  });
});

describe("Rental Business Rules", () => {
  describe("canCheckoutRental", () => {
    it("allows checkout when all conditions met", () => {
      const rental = {
        status: "reserved" as const,
        waiver_signed_at: "2024-01-01",
        deposit_paid: true,
      };
      expect(canCheckoutRental(rental)).toEqual({ allowed: true });
    });

    it("blocks checkout without waiver", () => {
      const rental = {
        status: "reserved" as const,
        waiver_signed_at: null,
        deposit_paid: true,
      };
      expect(canCheckoutRental(rental).allowed).toBe(false);
      expect(canCheckoutRental(rental).reason).toContain("Waiver");
    });

    it("blocks checkout without deposit", () => {
      const rental = {
        status: "reserved" as const,
        waiver_signed_at: "2024-01-01",
        deposit_paid: false,
      };
      expect(canCheckoutRental(rental).allowed).toBe(false);
      expect(canCheckoutRental(rental).reason).toContain("Deposit");
    });

    it("blocks checkout from wrong status", () => {
      const rental = {
        status: "pending_payment" as const,
        waiver_signed_at: "2024-01-01",
        deposit_paid: true,
      };
      expect(canCheckoutRental(rental).allowed).toBe(false);
    });
  });

  describe("canReturnRental", () => {
    it("allows return from checked_out", () => {
      expect(canReturnRental("checked_out")).toEqual({ allowed: true });
    });

    it("blocks return from other statuses", () => {
      expect(canReturnRental("reserved").allowed).toBe(false);
      expect(canReturnRental("returned").allowed).toBe(false);
    });
  });

  describe("canCancelRental", () => {
    it("allows cancellation from early stages", () => {
      expect(canCancelRental("pending_waiver").allowed).toBe(true);
      expect(canCancelRental("pending_payment").allowed).toBe(true);
      expect(canCancelRental("reserved").allowed).toBe(true);
    });

    it("blocks cancellation after checkout", () => {
      expect(canCancelRental("checked_out").allowed).toBe(false);
      expect(canCancelRental("returned").allowed).toBe(false);
      expect(canCancelRental("cancelled").allowed).toBe(false);
    });
  });

  describe("getNextRentalStatuses", () => {
    it("returns correct transitions", () => {
      expect(getNextRentalStatuses("pending_waiver")).toEqual(["pending_payment", "cancelled"]);
      expect(getNextRentalStatuses("checked_out")).toEqual(["returned"]);
      expect(getNextRentalStatuses("returned")).toEqual([]);
    });
  });
});

describe("Checkout/Return Preconditions", () => {
  describe("assertCheckoutPreconditions", () => {
    it("passes when all conditions met", () => {
      const rental = {
        status: "reserved" as const,
        waiver_signed_at: "2024-01-01",
        deposit_paid: true,
      };
      const bike = { status: "available" as const };
      expect(() => assertCheckoutPreconditions(rental, bike)).not.toThrow();
    });

    it("throws when rental not ready", () => {
      const rental = {
        status: "pending_payment" as const,
        waiver_signed_at: "2024-01-01",
        deposit_paid: true,
      };
      const bike = { status: "available" as const };
      expect(() => assertCheckoutPreconditions(rental, bike)).toThrow(ContractError);
    });

    it("throws when bike not available", () => {
      const rental = {
        status: "reserved" as const,
        waiver_signed_at: "2024-01-01",
        deposit_paid: true,
      };
      const bike = { status: "rented" as const };
      expect(() => assertCheckoutPreconditions(rental, bike)).toThrow(ContractError);
    });
  });

  describe("assertReturnPreconditions", () => {
    it("passes when rental is checked out with bike", () => {
      const rental = {
        status: "checked_out" as const,
        bike_id: "bike-123",
      };
      expect(() => assertReturnPreconditions(rental)).not.toThrow();
    });

    it("throws when rental not checked out", () => {
      const rental = {
        status: "reserved" as const,
        bike_id: "bike-123",
      };
      expect(() => assertReturnPreconditions(rental)).toThrow(ContractError);
    });

    it("throws when no bike assigned", () => {
      const rental = {
        status: "checked_out" as const,
        bike_id: null,
      };
      expect(() => assertReturnPreconditions(rental)).toThrow(ContractError);
    });
  });

  describe("assertValidDepositAmount", () => {
    it("accepts positive amounts", () => {
      expect(() => assertValidDepositAmount(50)).not.toThrow();
      expect(() => assertValidDepositAmount(0.01)).not.toThrow();
    });

    it("rejects zero or negative", () => {
      expect(() => assertValidDepositAmount(0)).toThrow(ContractError);
      expect(() => assertValidDepositAmount(-10)).toThrow(ContractError);
    });
  });
});

// =============================================================================
// ADDITIONAL BRANCH COVERAGE TESTS
// =============================================================================

describe("Inventory Condition Transitions — additional branches", () => {
  describe("assertValidConditionTransition", () => {
    it("allows same-state transition (from === to early return)", () => {
      // Specifically exercises the `if (from === to) return;` branch on line 75
      expect(() => assertValidConditionTransition("functional", "functional")).not.toThrow();
      expect(() => assertValidConditionTransition("broken", "broken")).not.toThrow();
    });

    it("rejects broken -> inaccurate", () => {
      expect(() => assertValidConditionTransition("broken", "inaccurate")).toThrow(ContractError);
    });
  });
});

describe("assertValidQuantity — field name parameter", () => {
  it("uses custom field name in error messages", () => {
    expect(() => assertValidQuantity(-1, "stock_count")).toThrow("stock_count cannot be negative");
    expect(() => assertValidQuantity(1.5, "stock_count")).toThrow("stock_count must be an integer");
  });
});

describe("assertValidInventoryPackingPriority — non-integer", () => {
  it("rejects non-integer priorities", () => {
    expect(() => assertValidInventoryPackingPriority(1.5)).toThrow(ContractError);
  });
});

describe("assertTransactionConsistency — additional branches", () => {
  it("throws if loss increases quantity", () => {
    expect(() => assertTransactionConsistency(10, 12, 2, "loss")).toThrow(ContractError);
  });

  it("throws if purchase decreases quantity", () => {
    expect(() => assertTransactionConsistency(10, 8, 2, "purchase")).toThrow(ContractError);
  });

  it("throws if loss quantity mismatches delta", () => {
    // delta = -3, transactionQuantity = 2 (should be 3)
    expect(() => assertTransactionConsistency(10, 7, 2, "loss")).toThrow(ContractError);
  });

  it("throws if purchase quantity mismatches delta", () => {
    // delta = 5, transactionQuantity = 3 (should be 5)
    expect(() => assertTransactionConsistency(10, 15, 3, "purchase")).toThrow(ContractError);
  });

  it("throws if check_out quantity mismatches delta", () => {
    // delta = -3, transactionQuantity = 2 (should be 3)
    expect(() => assertTransactionConsistency(10, 7, 2, "check_out")).toThrow(ContractError);
  });

  it("throws if adjustment quantity mismatches absolute delta", () => {
    // delta = 5, transactionQuantity = 3 (should be 5)
    expect(() => assertTransactionConsistency(10, 15, 3, "adjustment")).toThrow(ContractError);
  });
});

describe("shouldBeOnShoppingList — non-broken condition path", () => {
  it("returns true when condition_status is functional", () => {
    expect(
      shouldBeOnShoppingList({
        need_to_purchase: true,
        quantity_on_hand: 5,
        quantity_needed: 10,
        condition_status: "functional",
      }),
    ).toBe(true);
  });

  it("returns true when condition_status is null", () => {
    expect(
      shouldBeOnShoppingList({
        need_to_purchase: true,
        quantity_on_hand: 5,
        quantity_needed: 10,
        condition_status: null,
      }),
    ).toBe(true);
  });

  it("returns true when condition_status is undefined", () => {
    expect(
      shouldBeOnShoppingList({
        need_to_purchase: true,
        quantity_on_hand: 5,
        quantity_needed: 10,
      }),
    ).toBe(true);
  });
});

describe("Bike Status Transition — same-state early return", () => {
  describe("assertValidBikeStatusTransition", () => {
    it("allows same-state transition (from === to early return)", () => {
      expect(() => assertValidBikeStatusTransition("available", "available")).not.toThrow();
      expect(() => assertValidBikeStatusTransition("retired", "retired")).not.toThrow();
    });
  });
});

describe("Rental Status Transition — same-state early return", () => {
  describe("assertValidRentalStatusTransition", () => {
    it("allows same-state transition (from === to early return)", () => {
      expect(() => assertValidRentalStatusTransition("checked_out", "checked_out")).not.toThrow();
      expect(() => assertValidRentalStatusTransition("returned", "returned")).not.toThrow();
    });
  });
});

// =============================================================================
// BRANCH COVERAGE: valid non-same-state transitions (false branch of if (!isValid...))
// =============================================================================

describe("assertValidConditionTransition — valid non-same-state transition", () => {
  it("does not throw for a valid non-same-state transition", () => {
    // Exercises the false branch of `if (!isValidConditionTransition(from, to))`
    expect(() => assertValidConditionTransition("functional", "needs_repair")).not.toThrow();
    expect(() => assertValidConditionTransition("needs_repair", "functional")).not.toThrow();
    expect(() => assertValidConditionTransition("broken", "needs_repair")).not.toThrow();
  });
});

describe("assertValidBikeStatusTransition — valid non-same-state transition", () => {
  it("does not throw for a valid bike status transition", () => {
    // Exercises the false branch of `if (!isValidBikeStatusTransition(from, to))`
    expect(() => assertValidBikeStatusTransition("available", "rented")).not.toThrow();
    expect(() => assertValidBikeStatusTransition("rented", "available")).not.toThrow();
    expect(() => assertValidBikeStatusTransition("maintenance", "available")).not.toThrow();
  });
});

describe("isValidRentalStatusTransition — same-state returns true", () => {
  it("returns true for same-state rental transitions", () => {
    // Exercises the `if (from === to) return true` branch in isValidRentalStatusTransition
    for (const status of RENTAL_STATUSES) {
      expect(isValidRentalStatusTransition(status, status)).toBe(true);
    }
  });
});

describe("assertValidRentalStatusTransition — valid non-same-state transition", () => {
  it("does not throw for a valid non-same-state rental transition", () => {
    // Exercises the false branch of `if (!isValidRentalStatusTransition(from, to))`
    expect(() => assertValidRentalStatusTransition("pending_waiver", "cancelled")).not.toThrow();
    expect(() => assertValidRentalStatusTransition("reserved", "checked_out")).not.toThrow();
    expect(() => assertValidRentalStatusTransition("checked_out", "returned")).not.toThrow();
  });
});

describe("Constants", () => {
  it("has all expected inventory categories", () => {
    expect(INVENTORY_CATEGORIES).toContain("infrastructure");
    expect(INVENTORY_CATEGORIES).toContain("kitchen");
    expect(INVENTORY_CATEGORIES).toContain("tools");
    expect(INVENTORY_CATEGORIES).toContain("safety");
  });

  it("has all expected locations", () => {
    expect(INVENTORY_LOCATIONS).toContain("container_b1");
    expect(INVENTORY_LOCATIONS).toContain("container_b2");
    expect(INVENTORY_LOCATIONS).toContain("chilly");
  });

  it("has consistent transition tables", () => {
    // Every status should have an entry in transitions
    for (const status of BIKE_STATUSES) {
      expect(BIKE_STATUS_TRANSITIONS[status]).toBeDefined();
    }
    for (const status of RENTAL_STATUSES) {
      expect(RENTAL_STATUS_TRANSITIONS[status]).toBeDefined();
    }
    for (const condition of INVENTORY_CONDITIONS) {
      expect(INVENTORY_CONDITION_TRANSITIONS[condition]).toBeDefined();
    }
  });
});
