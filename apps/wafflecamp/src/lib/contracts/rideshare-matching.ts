/**
 * Rideshare Matching Status State Machine
 *
 * Defines valid status transitions for the rideshare_matchings table.
 * A matching starts as pending when a driver accepts a passenger request,
 * becomes confirmed once both parties commit, and can be cancelled by either.
 *
 * Flow:
 *   pending → confirmed (both parties commit)
 *   pending → cancelled (either party withdraws before confirmation)
 *   confirmed → cancelled (cancellation after confirmation)
 */

import { ContractError } from "./index";

/** All valid rideshare matching statuses */
export const RIDESHARE_MATCHING_STATUSES = ["pending", "confirmed", "cancelled"] as const;

export type RideshareMatchingStatus = (typeof RIDESHARE_MATCHING_STATUSES)[number];

/** Terminal statuses — no further transitions allowed */
export const TERMINAL_MATCHING_STATUSES: RideshareMatchingStatus[] = ["cancelled"];

/**
 * Valid matching status transitions.
 * Key = current status, Value = array of allowed next statuses.
 */
const MATCHING_TRANSITIONS: Record<RideshareMatchingStatus, RideshareMatchingStatus[]> = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["cancelled"],
  cancelled: [],
};

/**
 * Check if a matching status transition is valid.
 */
export function isValidMatchingTransition(from: RideshareMatchingStatus, to: RideshareMatchingStatus): boolean {
  return MATCHING_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Assert that a matching status transition is valid.
 * Throws ContractError if the transition is not allowed.
 */
export function assertValidMatchingTransition(from: RideshareMatchingStatus, to: RideshareMatchingStatus): void {
  if (!isValidMatchingTransition(from, to)) {
    throw new ContractError(
      `Invalid rideshare matching status transition: ${from} → ${to}. Allowed: [${MATCHING_TRANSITIONS[from]?.join(", ") || "none"}]`,
      "precondition",
    );
  }
}
