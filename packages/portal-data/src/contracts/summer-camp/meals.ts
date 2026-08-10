/**
 * Summer camp meal planning helpers.
 */

import { ContractError } from "../index";
import type { AttendeeArrivalDeparture } from "./arrival";
import { getAttendeesOnDate } from "./arrival";
import { type AttendeeDietaryProfile, aggregateDietaryRestrictions, type DietaryRestriction } from "./dietary";

// =============================================================================
// MEAL PLANNING
// =============================================================================

export const MEAL_TYPES = ["breakfast", "lunch", "dinner", "snacks"] as const;
export type MealType = (typeof MEAL_TYPES)[number];

/**
 * Assert valid meal type
 */
export function assertValidMealType(meal: string): asserts meal is MealType {
  if (!MEAL_TYPES.includes(meal as MealType)) {
    throw new ContractError(`Invalid meal type: ${meal}. Must be one of: ${MEAL_TYPES.join(", ")}`, "precondition");
  }
}

export interface MealPlan {
  date: string;
  meal_type: MealType;
  menu_description: string | null;
  expected_headcount: number;
  actual_headcount: number | null;
  cook_lead_id: string | null;
  prep_helpers_needed: number;
  prep_helpers_signed_up: number;
  notes: string | null;
}

export interface AttendeeMealRsvp {
  user_id: string;
  date: string;
  meals: MealType[];
}

/**
 * Calculate expected headcount for a meal based on RSVPs
 */
export function calculateMealHeadcount(
  attendees: AttendeeArrivalDeparture[],
  mealRsvps: AttendeeMealRsvp[],
  date: string,
  mealType: MealType,
): number {
  // Get attendees present on that date
  const presentAttendees = getAttendeesOnDate(attendees, date);
  const presentUserIds = new Set(presentAttendees.map((a) => a.user_id));

  // Count RSVPs for this specific meal, and note in the same pass whether the
  // meal (date + mealType) has any RSVP at all — the fallback below needs that,
  // and a second .filter() over mealRsvps would re-walk the list and allocate.
  // Per-meal scope (PLA-1023): RSVPs on breakfast must not suppress the fallback
  // for lunch/dinner that day.
  let count = 0;
  let hasRsvpForMeal = false;
  for (const rsvp of mealRsvps) {
    if (rsvp.date !== date) continue;
    if (!rsvp.meals.includes(mealType)) continue;
    hasRsvpForMeal = true;
    if (presentUserIds.has(rsvp.user_id)) {
      count++;
    }
  }

  // No RSVPs for this meal: assume everyone present eats (per-meal opt-out).
  if (!hasRsvpForMeal) {
    return presentAttendees.length;
  }

  return count;
}

/**
 * Check if meal has enough prep helpers
 */
export function mealHasEnoughHelpers(meal: MealPlan): boolean {
  return meal.prep_helpers_signed_up >= meal.prep_helpers_needed;
}

/**
 * Get meals missing cook leads
 */
export function getMealsWithoutCooks(meals: MealPlan[]): MealPlan[] {
  return meals.filter((m) => m.cook_lead_id === null);
}

/**
 * Get meals with dietary conflicts (no suitable options)
 */
export function getMealDietaryConflicts(
  _meal: MealPlan,
  attendeeProfiles: AttendeeDietaryProfile[],
  mealAccommodates: DietaryRestriction[],
): DietaryRestriction[] {
  const requiredRestrictions = aggregateDietaryRestrictions(attendeeProfiles);
  return requiredRestrictions.filter((r) => !mealAccommodates.includes(r));
}
