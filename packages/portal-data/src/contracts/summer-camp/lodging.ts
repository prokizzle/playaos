/**
 * Summer camp lodging types and bed/cost consistency rules.
 */

import { ContractError } from "../index";

// =============================================================================
// LODGING TYPES
// =============================================================================

export const LODGING_TYPES = ["airbnb", "camping", "day_trip"] as const;
export type LodgingType = (typeof LODGING_TYPES)[number];

/**
 * Assert valid lodging type
 */
export function assertValidLodgingType(type: string): asserts type is LodgingType {
  if (!LODGING_TYPES.includes(type as LodgingType)) {
    throw new ContractError(
      `Invalid lodging type: ${type}. Must be one of: ${LODGING_TYPES.join(", ")}`,
      "precondition",
    );
  }
}

/**
 * Check if lodging type requires bed assignment
 */
export function lodgingRequiresBed(type: LodgingType): boolean {
  return type === "airbnb";
}

/**
 * Check if lodging type incurs airbnb cost
 */
export function lodgingHasAirbnbCost(type: LodgingType): boolean {
  return type === "airbnb";
}

/**
 * Assert bed assignment is consistent with lodging type
 */
export function assertBedConsistency(lodgingType: LodgingType, needsBed: boolean): void {
  if (lodgingType !== "airbnb" && needsBed) {
    throw new ContractError("Only airbnb lodging can request a bed", "precondition");
  }
}
