/**
 * Design by Contract: Inventory Management
 *
 * Defines state machines and business rules for:
 * - Inventory items (condition, transactions)
 * - Bike inventory (availability state machine)
 * - Bike rentals (rental flow state machine)
 */

import { ContractError, invariant, requires } from "./index";

// =============================================================================
// INVENTORY ITEM CONTRACTS
// =============================================================================

export const INVENTORY_CATEGORIES = [
  "infrastructure",
  "kitchen",
  "power",
  "water",
  "swag",
  "tools",
  "safety",
  "decor",
  "other",
] as const;
export type InventoryCategory = (typeof INVENTORY_CATEGORIES)[number];

export const INVENTORY_LOCATIONS = [
  "container_b1",
  "container_b2",
  "container_b3",
  "chilly",
  "storage_unit",
  "personal",
  "onsite",
  "offsite",
  "unknown",
] as const;
export type InventoryLocation = (typeof INVENTORY_LOCATIONS)[number];

export const INVENTORY_CONDITIONS = ["functional", "needs_repair", "inaccurate", "broken"] as const;
export type InventoryCondition = (typeof INVENTORY_CONDITIONS)[number];

export const INVENTORY_USAGE_CATEGORIES = ["general", "external_gifts", "medical", "restricted", "consumable"] as const;
export type InventoryUsageCategory = (typeof INVENTORY_USAGE_CATEGORIES)[number];

export const INVENTORY_TRANSACTION_TYPES = ["check_out", "check_in", "adjustment", "loss", "purchase"] as const;
export type InventoryTransactionType = (typeof INVENTORY_TRANSACTION_TYPES)[number];

/**
 * Valid condition transitions - items can move between any condition
 * except broken items should be repaired before becoming functional
 */
export const INVENTORY_CONDITION_TRANSITIONS: Record<InventoryCondition, InventoryCondition[]> = {
  functional: ["needs_repair", "inaccurate", "broken"],
  needs_repair: ["functional", "inaccurate", "broken"],
  inaccurate: ["functional", "needs_repair", "broken"],
  broken: ["needs_repair"], // Must go through repair before functional
};

/**
 * Check if condition transition is valid
 */
export function isValidConditionTransition(from: InventoryCondition, to: InventoryCondition): boolean {
  if (from === to) return true;
  return INVENTORY_CONDITION_TRANSITIONS[from].includes(to);
}

/**
 * Assert condition transition is valid
 */
export function assertValidConditionTransition(from: InventoryCondition | null, to: InventoryCondition): void {
  if (from === null) return; // New items can have any condition
  if (from === to) return;

  if (!isValidConditionTransition(from, to)) {
    throw new ContractError(
      `Invalid condition transition from '${from}' to '${to}'. Broken items must go through repair.`,
      "precondition",
    );
  }
}

/**
 * Assert valid inventory category
 */
export function assertValidCategory(category: string): asserts category is InventoryCategory {
  if (!INVENTORY_CATEGORIES.includes(category as InventoryCategory)) {
    throw new ContractError(
      `Invalid inventory category: ${category}. Must be one of: ${INVENTORY_CATEGORIES.join(", ")}`,
      "precondition",
    );
  }
}

/**
 * Assert valid inventory location
 */
export function assertValidLocation(location: string): asserts location is InventoryLocation {
  if (!INVENTORY_LOCATIONS.includes(location as InventoryLocation)) {
    throw new ContractError(
      `Invalid inventory location: ${location}. Must be one of: ${INVENTORY_LOCATIONS.join(", ")}`,
      "precondition",
    );
  }
}

/**
 * Assert valid inventory condition
 */
export function assertValidCondition(condition: string): asserts condition is InventoryCondition {
  if (!INVENTORY_CONDITIONS.includes(condition as InventoryCondition)) {
    throw new ContractError(
      `Invalid inventory condition: ${condition}. Must be one of: ${INVENTORY_CONDITIONS.join(", ")}`,
      "precondition",
    );
  }
}

/**
 * Assert valid transaction type
 */
export function assertValidTransactionType(type: string): asserts type is InventoryTransactionType {
  if (!INVENTORY_TRANSACTION_TYPES.includes(type as InventoryTransactionType)) {
    throw new ContractError(
      `Invalid transaction type: ${type}. Must be one of: ${INVENTORY_TRANSACTION_TYPES.join(", ")}`,
      "precondition",
    );
  }
}

/**
 * Assert quantity is non-negative
 */
export function assertValidQuantity(quantity: number, field = "quantity"): void {
  requires(Number.isInteger(quantity), `${field} must be an integer`);
  requires(quantity >= 0, `${field} cannot be negative`);
}

/**
 * Assert inventory packing priority is in valid range (1-100)
 */
export function assertValidInventoryPackingPriority(priority: number): void {
  requires(Number.isInteger(priority), "Packing priority must be an integer");
  requires(priority >= 1 && priority <= 100, "Packing priority must be between 1 and 100");
}

/**
 * Assert unit cost is valid (positive or null)
 */
export function assertValidUnitCost(cost: number | null): void {
  if (cost !== null) {
    requires(cost >= 0, "Unit cost cannot be negative");
  }
}

/**
 * Validate transaction quantity change is consistent
 */
export function assertTransactionConsistency(
  previousQuantity: number,
  newQuantity: number,
  transactionQuantity: number,
  transactionType: InventoryTransactionType,
): void {
  const delta = newQuantity - previousQuantity;

  switch (transactionType) {
    case "check_in":
    case "purchase":
      invariant(delta > 0, `${transactionType} must increase quantity`);
      invariant(
        delta === transactionQuantity,
        `Transaction quantity (${transactionQuantity}) must equal change (${delta})`,
      );
      break;
    case "check_out":
    case "loss":
      invariant(delta < 0, `${transactionType} must decrease quantity`);
      invariant(
        Math.abs(delta) === transactionQuantity,
        `Transaction quantity (${transactionQuantity}) must equal change (${Math.abs(delta)})`,
      );
      break;
    case "adjustment":
      invariant(
        Math.abs(delta) === transactionQuantity,
        `Transaction quantity (${transactionQuantity}) must equal absolute change (${Math.abs(delta)})`,
      );
      break;
  }
}

/**
 * Check if item needs to be on shopping list
 */
export function shouldBeOnShoppingList(item: {
  need_to_purchase: boolean;
  quantity_on_hand: number;
  quantity_needed: number | null;
  condition_status?: InventoryCondition | null;
}): boolean {
  if (!item.need_to_purchase) return false;
  if (item.quantity_needed === null) return false;
  if (item.quantity_needed <= item.quantity_on_hand) return false;
  if (item.condition_status === "broken") return false;
  return true;
}

/**
 * Calculate quantity to buy
 */
export function calculateQuantityToBuy(quantityOnHand: number, quantityNeeded: number | null): number {
  if (quantityNeeded === null) return 0;
  return Math.max(0, quantityNeeded - quantityOnHand);
}

// =============================================================================
// BIKE INVENTORY CONTRACTS
// =============================================================================

export const BIKE_STATUSES = ["available", "rented", "maintenance", "retired"] as const;
export type BikeStatus = (typeof BIKE_STATUSES)[number];

export const BIKE_TERMINAL_STATUSES: BikeStatus[] = ["retired"];

/**
 * Valid bike status transitions
 */
export const BIKE_STATUS_TRANSITIONS: Record<BikeStatus, BikeStatus[]> = {
  available: ["rented", "maintenance", "retired"],
  rented: ["available", "maintenance"], // Return or needs repair
  maintenance: ["available", "retired"], // Fixed or beyond repair
  retired: [], // Terminal state
};

/**
 * Check if bike status transition is valid
 */
export function isValidBikeStatusTransition(from: BikeStatus, to: BikeStatus): boolean {
  if (from === to) return true;
  return BIKE_STATUS_TRANSITIONS[from].includes(to);
}

/**
 * Assert bike status transition is valid
 */
export function assertValidBikeStatusTransition(from: BikeStatus | null, to: BikeStatus): void {
  if (from === null) return;
  if (from === to) return;

  if (!isValidBikeStatusTransition(from, to)) {
    throw new ContractError(`Invalid bike status transition from '${from}' to '${to}'`, "precondition");
  }
}

/**
 * Assert bike is not in terminal status
 */
export function assertBikeNotRetired(status: BikeStatus | null): void {
  if (status !== null && BIKE_TERMINAL_STATUSES.includes(status)) {
    throw new ContractError("Cannot modify a retired bike", "precondition");
  }
}

/**
 * Assert valid bike status
 */
export function assertValidBikeStatus(status: string): asserts status is BikeStatus {
  if (!BIKE_STATUSES.includes(status as BikeStatus)) {
    throw new ContractError(
      `Invalid bike status: ${status}. Must be one of: ${BIKE_STATUSES.join(", ")}`,
      "precondition",
    );
  }
}

/**
 * Check if bike can be rented
 */
export function canRentBike(status: BikeStatus): { allowed: boolean; reason?: string } {
  if (status === "available") {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: `Bike is currently ${status} and cannot be rented`,
  };
}

/**
 * Get next possible bike statuses
 */
export function getNextBikeStatuses(current: BikeStatus): BikeStatus[] {
  return BIKE_STATUS_TRANSITIONS[current];
}

// =============================================================================
// BIKE RENTAL CONTRACTS
// =============================================================================

export const RENTAL_STATUSES = [
  "pending_waiver",
  "pending_payment",
  "reserved",
  "checked_out",
  "returned",
  "cancelled",
] as const;
export type RentalStatus = (typeof RENTAL_STATUSES)[number];

export const RENTAL_TERMINAL_STATUSES: RentalStatus[] = ["returned", "cancelled"];

export const DEPOSIT_STATUSES = ["pending", "refunded", "forfeited"] as const;
export type DepositStatus = (typeof DEPOSIT_STATUSES)[number];

/**
 * Valid rental status transitions
 * Flow: pending_waiver -> pending_payment -> reserved -> checked_out -> returned
 * Cancellation allowed from: pending_waiver, pending_payment, reserved
 */
export const RENTAL_STATUS_TRANSITIONS: Record<RentalStatus, RentalStatus[]> = {
  pending_waiver: ["pending_payment", "cancelled"],
  pending_payment: ["reserved", "cancelled"],
  reserved: ["checked_out", "cancelled"],
  checked_out: ["returned"],
  returned: [], // Terminal
  cancelled: [], // Terminal
};

/**
 * Check if rental status transition is valid
 */
export function isValidRentalStatusTransition(from: RentalStatus, to: RentalStatus): boolean {
  if (from === to) return true;
  return RENTAL_STATUS_TRANSITIONS[from].includes(to);
}

/**
 * Assert rental status transition is valid
 */
export function assertValidRentalStatusTransition(from: RentalStatus | null, to: RentalStatus): void {
  if (from === null) return;
  if (from === to) return;

  if (!isValidRentalStatusTransition(from, to)) {
    throw new ContractError(`Invalid rental status transition from '${from}' to '${to}'`, "precondition");
  }
}

/**
 * Assert rental is not in terminal status
 */
export function assertRentalNotTerminal(status: RentalStatus | null): void {
  if (status !== null && RENTAL_TERMINAL_STATUSES.includes(status)) {
    throw new ContractError(`Cannot modify a rental that is already ${status}`, "precondition");
  }
}

/**
 * Assert valid rental status
 */
export function assertValidRentalStatus(status: string): asserts status is RentalStatus {
  if (!RENTAL_STATUSES.includes(status as RentalStatus)) {
    throw new ContractError(
      `Invalid rental status: ${status}. Must be one of: ${RENTAL_STATUSES.join(", ")}`,
      "precondition",
    );
  }
}

/**
 * Assert valid deposit status
 */
export function assertValidDepositStatus(status: string): asserts status is DepositStatus {
  if (!DEPOSIT_STATUSES.includes(status as DepositStatus)) {
    throw new ContractError(
      `Invalid deposit status: ${status}. Must be one of: ${DEPOSIT_STATUSES.join(", ")}`,
      "precondition",
    );
  }
}

/**
 * Check if rental can be checked out
 */
export function canCheckoutRental(rental: {
  status: RentalStatus;
  waiver_signed_at: string | null;
  deposit_paid: boolean;
}): { allowed: boolean; reason?: string } {
  if (rental.status !== "reserved") {
    return {
      allowed: false,
      reason: `Rental must be in 'reserved' status to checkout (currently: ${rental.status})`,
    };
  }
  if (!rental.waiver_signed_at) {
    return { allowed: false, reason: "Waiver must be signed before checkout" };
  }
  if (!rental.deposit_paid) {
    return { allowed: false, reason: "Deposit must be paid before checkout" };
  }
  return { allowed: true };
}

/**
 * Check if rental can be returned
 */
export function canReturnRental(status: RentalStatus): { allowed: boolean; reason?: string } {
  if (status === "checked_out") {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: `Rental must be 'checked_out' to return (currently: ${status})`,
  };
}

/**
 * Check if rental can be cancelled
 */
export function canCancelRental(status: RentalStatus): { allowed: boolean; reason?: string } {
  const cancellableStatuses: RentalStatus[] = ["pending_waiver", "pending_payment", "reserved"];
  if (cancellableStatuses.includes(status)) {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: `Cannot cancel rental in '${status}' status`,
  };
}

/**
 * Get next possible rental statuses
 */
export function getNextRentalStatuses(current: RentalStatus): RentalStatus[] {
  return RENTAL_STATUS_TRANSITIONS[current];
}

/**
 * Assert checkout preconditions are met
 */
export function assertCheckoutPreconditions(
  rental: { status: RentalStatus; waiver_signed_at: string | null; deposit_paid: boolean },
  bike: { status: BikeStatus },
): void {
  const rentalCheck = canCheckoutRental(rental);
  if (!rentalCheck.allowed) {
    throw new ContractError(rentalCheck.reason ?? "Checkout preconditions not met", "precondition");
  }

  const bikeCheck = canRentBike(bike.status);
  if (!bikeCheck.allowed) {
    throw new ContractError(bikeCheck.reason ?? "Bike not available", "precondition");
  }
}

/**
 * Assert return preconditions are met
 */
export function assertReturnPreconditions(rental: { status: RentalStatus; bike_id: string | null }): void {
  const check = canReturnRental(rental.status);
  if (!check.allowed) {
    throw new ContractError(check.reason ?? "Return preconditions not met", "precondition");
  }
  requires(rental.bike_id !== null, "Cannot return rental without assigned bike");
}

/**
 * Assert deposit amount is valid
 */
export function assertValidDepositAmount(amount: number): void {
  requires(amount > 0, "Deposit amount must be positive");
}

/**
 * Cross-entity postcondition: validates that a bike rental's status is consistent
 * with its associated bike's status. A checked-out rental must have the bike marked
 * as "rented"; other rental states should not have the bike marked as "rented".
 *
 * Use as a postcondition after checkout/return DB writes — log via logError, don't throw.
 */
export function assertBikeRentalConsistency(rentalStatus: RentalStatus, bikeStatus: BikeStatus): void {
  if (rentalStatus === "checked_out" && bikeStatus !== "rented") {
    throw new ContractError(
      `Rental is checked_out but bike status is "${bikeStatus}" — expected "rented"`,
      "postcondition",
    );
  }
  if (rentalStatus !== "checked_out" && bikeStatus === "rented") {
    throw new ContractError(
      `Bike status is "rented" but rental status is "${rentalStatus}" — expected "checked_out"`,
      "postcondition",
    );
  }
}
