/**
 * Summer camp RSVP status machine and validators.
 */

import { ContractError } from "../index";

// =============================================================================
// RSVP STATE MACHINE
// =============================================================================

export const RSVP_STATUSES = ["pending", "confirmed", "cancelled"] as const;
export type RsvpStatus = (typeof RSVP_STATUSES)[number];

export const RSVP_TERMINAL_STATUSES: RsvpStatus[] = ["cancelled"];

/**
 * Valid RSVP status transitions
 */
export const RSVP_STATUS_TRANSITIONS: Record<RsvpStatus, RsvpStatus[]> = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["cancelled"], // Can cancel after confirming
  // Re-RSVPing confirms directly: the RSVP action IS the confirmation
  // (Waffles parity — its route wrote status 'confirmed'). 'pending' stays
  // reachable for a future explicit waitlist/pre-confirm flow.
  cancelled: ["pending", "confirmed"],
};

/**
 * Check if RSVP status transition is valid
 */
export function isValidRsvpTransition(from: RsvpStatus, to: RsvpStatus): boolean {
  if (from === to) return true;
  return RSVP_STATUS_TRANSITIONS[from].includes(to);
}

/**
 * Assert RSVP status transition is valid
 */
export function assertValidRsvpTransition(from: RsvpStatus | null, to: RsvpStatus): void {
  if (from === null) return;
  if (from === to) return;

  if (!isValidRsvpTransition(from, to)) {
    throw new ContractError(`Invalid RSVP transition from '${from}' to '${to}'`, "precondition");
  }
}

/**
 * Assert valid RSVP status
 */
export function assertValidRsvpStatus(status: string): asserts status is RsvpStatus {
  if (!RSVP_STATUSES.includes(status as RsvpStatus)) {
    throw new ContractError(
      `Invalid RSVP status: ${status}. Must be one of: ${RSVP_STATUSES.join(", ")}`,
      "precondition",
    );
  }
}
