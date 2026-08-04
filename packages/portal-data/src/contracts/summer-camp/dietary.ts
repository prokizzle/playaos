/**
 * Summer camp dietary restrictions and food allergy helpers.
 */

import { ContractError } from "../index";

// =============================================================================
// DIETARY RESTRICTIONS & ALLERGIES
// =============================================================================

/**
 * Common dietary restrictions
 */
export const DIETARY_RESTRICTIONS = [
  "vegetarian",
  "vegan",
  "pescatarian",
  "gluten_free",
  "dairy_free",
  "nut_free",
  "kosher",
  "halal",
  "low_sodium",
  "diabetic",
  "other",
] as const;
export type DietaryRestriction = (typeof DIETARY_RESTRICTIONS)[number];

/**
 * Common food allergies (medical severity)
 */
export const FOOD_ALLERGIES = [
  "peanuts",
  "tree_nuts",
  "dairy",
  "eggs",
  "wheat",
  "soy",
  "fish",
  "shellfish",
  "sesame",
  "other",
] as const;
export type FoodAllergy = (typeof FOOD_ALLERGIES)[number];

/**
 * Assert valid dietary restriction
 */
export function assertValidDietaryRestriction(restriction: string): asserts restriction is DietaryRestriction {
  if (!DIETARY_RESTRICTIONS.includes(restriction as DietaryRestriction)) {
    throw new ContractError(
      `Invalid dietary restriction: ${restriction}. Must be one of: ${DIETARY_RESTRICTIONS.join(", ")}`,
      "precondition",
    );
  }
}

/**
 * Assert valid food allergy
 */
export function assertValidFoodAllergy(allergy: string): asserts allergy is FoodAllergy {
  if (!FOOD_ALLERGIES.includes(allergy as FoodAllergy)) {
    throw new ContractError(
      `Invalid food allergy: ${allergy}. Must be one of: ${FOOD_ALLERGIES.join(", ")}`,
      "precondition",
    );
  }
}

/**
 * Attendee dietary profile
 */
export interface AttendeeDietaryProfile {
  user_id: string;
  dietary_restrictions: DietaryRestriction[];
  food_allergies: FoodAllergy[];
  allergy_severity: "mild" | "moderate" | "severe" | null;
  dietary_notes: string | null;
}

/** @deprecated Misspelling kept for compatibility — use {@link AttendeeDietaryProfile}. */
export type AttendeDietaryProfile = AttendeeDietaryProfile;

/**
 * Check if attendee has any allergies
 */
export function hasAllergies(profile: AttendeeDietaryProfile): boolean {
  return profile.food_allergies.length > 0;
}

/**
 * Check if attendee has severe allergies (requires special handling)
 */
export function hasSevereAllergies(profile: AttendeeDietaryProfile): boolean {
  return profile.allergy_severity === "severe" && profile.food_allergies.length > 0;
}

/**
 * Get all unique dietary restrictions for a group
 */
export function aggregateDietaryRestrictions(profiles: AttendeeDietaryProfile[]): DietaryRestriction[] {
  const restrictions = new Set<DietaryRestriction>();
  for (const profile of profiles) {
    for (const restriction of profile.dietary_restrictions) {
      restrictions.add(restriction);
    }
  }
  return Array.from(restrictions);
}

/**
 * Get all unique allergies for a group (for kitchen awareness)
 */
export function aggregateAllergies(profiles: AttendeeDietaryProfile[]): FoodAllergy[] {
  const allergies = new Set<FoodAllergy>();
  for (const profile of profiles) {
    for (const allergy of profile.food_allergies) {
      allergies.add(allergy);
    }
  }
  return Array.from(allergies);
}
