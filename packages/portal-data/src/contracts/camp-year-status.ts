import { ContractError } from "./index";

// =============================================================================
// CAMP YEAR STATUS STATE MACHINE
// =============================================================================

/**
 * Camp year lifecycle statuses (DB constraint: migration 00109)
 * - planning: Year is being planned (default for new years)
 * - active: Year is currently active
 * - finalized: Year has been completed and archived
 */
export const CAMP_YEAR_STATUSES = ["planning", "active", "finalized"] as const;
export type CampYearStatus = (typeof CAMP_YEAR_STATUSES)[number];

/**
 * Valid status transitions
 *
 * planning -> active (year begins)
 * active -> finalized (year ends, data archived)
 * finalized -> (terminal — start a new year via rollover instead)
 */
export const CAMP_YEAR_TRANSITIONS: Record<CampYearStatus, CampYearStatus[]> = {
  planning: ["active"],
  active: ["finalized"],
  finalized: [], // Terminal — new year created via rollover_year RPC
};

/**
 * Check if status transition is valid
 */
export function isValidCampYearTransition(from: CampYearStatus, to: CampYearStatus): boolean {
  if (from === to) return true;
  return CAMP_YEAR_TRANSITIONS[from].includes(to);
}

/**
 * Assert status transition is valid
 */
export function assertValidCampYearTransition(from: CampYearStatus, to: CampYearStatus): void {
  if (from === to) return;

  if (!isValidCampYearTransition(from, to)) {
    throw new ContractError(`Invalid camp year status transition from '${from}' to '${to}'`, "precondition");
  }
}

/**
 * Assert valid camp year status
 */
export function assertValidCampYearStatus(status: string): asserts status is CampYearStatus {
  if (!CAMP_YEAR_STATUSES.includes(status as CampYearStatus)) {
    throw new ContractError(
      `Invalid camp year status: ${status}. Must be one of: ${CAMP_YEAR_STATUSES.join(", ")}`,
      "precondition",
    );
  }
}

/**
 * Check if a year can be finalized
 */
export function canFinalize(status: CampYearStatus): boolean {
  return status === "active";
}

/**
 * Check if a year is finalized (eligible for rollover)
 */
export function isFinalized(status: CampYearStatus): boolean {
  return status === "finalized";
}

/**
 * Check if a year is still mutable (planning or active)
 */
export function isMutable(status: CampYearStatus): boolean {
  return status !== "finalized";
}
