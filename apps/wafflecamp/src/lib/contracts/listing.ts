/**
 * Listing Status State Machine
 *
 * Defines valid status transitions for the listings table.
 * Listings are simple 2-state: active (visible) or removed (soft-deleted).
 * Either state can transition to the other, allowing restoration.
 *
 * Flow:
 *   active → removed (listing taken down)
 *   removed → active (listing restored)
 */

import { ContractError } from "./index";

/** All valid listing statuses */
export const LISTING_STATUSES = ["active", "removed"] as const;

export type ListingStatus = (typeof LISTING_STATUSES)[number];

/**
 * Valid listing status transitions.
 * Key = current status, Value = array of allowed next statuses.
 */
const LISTING_TRANSITIONS: Record<ListingStatus, ListingStatus[]> = {
  active: ["removed"],
  removed: ["active"],
};

/**
 * Check if a listing status transition is valid.
 */
export function isValidListingTransition(from: ListingStatus, to: ListingStatus): boolean {
  return LISTING_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Assert that a listing status transition is valid.
 * Throws ContractError if the transition is not allowed.
 */
export function assertValidListingTransition(from: ListingStatus, to: ListingStatus): void {
  if (!isValidListingTransition(from, to)) {
    throw new ContractError(
      `Invalid listing status transition: ${from} → ${to}. Allowed: [${LISTING_TRANSITIONS[from]?.join(", ") || "none"}]`,
      "precondition",
    );
  }
}
