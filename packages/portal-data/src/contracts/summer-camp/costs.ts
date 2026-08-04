/**
 * Summer camp RSVP cost calculation helpers.
 */

import { requires } from "../index";
import type { LodgingType } from "./lodging";

// =============================================================================
// COST CALCULATION
// =============================================================================

export interface SummerCampCosts {
  airbnb_cost_per_person: number;
  food_cost_per_person: number;
}

export interface RsvpCostCalculation {
  lodging_type: LodgingType;
  owes_airbnb: boolean;
  owes_food: boolean;
  amount_paid: number;
}

/**
 * Calculate total amount owed for RSVP
 */
export function calculateAmountOwed(rsvp: RsvpCostCalculation, costs: SummerCampCosts): number {
  let total = 0;
  if (rsvp.owes_airbnb && rsvp.lodging_type === "airbnb") {
    total += costs.airbnb_cost_per_person;
  }
  if (rsvp.owes_food) {
    total += costs.food_cost_per_person;
  }
  return total;
}

/**
 * Calculate remaining balance
 */
export function calculateBalance(rsvp: RsvpCostCalculation, costs: SummerCampCosts): number {
  const owed = calculateAmountOwed(rsvp, costs);
  return owed - rsvp.amount_paid;
}

/**
 * Check if RSVP is paid in full
 */
export function isPaidInFull(rsvp: RsvpCostCalculation, costs: SummerCampCosts): boolean {
  return calculateBalance(rsvp, costs) <= 0;
}

/**
 * Assert cost per person is valid
 */
export function assertValidCostPerPerson(cost: number, field: string): void {
  requires(cost >= 0, `${field} cannot be negative`);
  requires(cost <= 1000, `${field} seems unreasonably high (max $1000)`);
}
