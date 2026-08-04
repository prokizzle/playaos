/**
 * Summer camp attendance capacity helpers.
 */

import { ContractError } from "../index";

// =============================================================================
// ATTENDANCE TRACKING
// =============================================================================

export interface SummerCampAttendanceSummary {
  total_rsvps: number;
  confirmed: number;
  pending: number;
  cancelled: number;
  airbnb_count: number;
  camping_count: number;
  day_trip_count: number;
}

/**
 * Check if event has capacity for more RSVPs
 */
export function hasCapacity(currentConfirmed: number, maxAttendees: number | null): boolean {
  if (maxAttendees === null) return true;
  return currentConfirmed < maxAttendees;
}

/**
 * Assert event has capacity
 */
export function assertEventHasCapacity(currentConfirmed: number, maxAttendees: number | null): void {
  if (!hasCapacity(currentConfirmed, maxAttendees)) {
    throw new ContractError(`Event is at capacity (${maxAttendees} attendees)`, "precondition");
  }
}
