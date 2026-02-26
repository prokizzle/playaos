/**
 * Interview Booking Status State Machine
 *
 * Defines valid status transitions for interview_bookings.
 * All terminal states (cancelled, completed, no_show, expired) have no
 * outgoing transitions — once reached, a booking cannot change status.
 *
 * Flow:
 *   confirmed → completed  (interview took place)
 *   confirmed → cancelled   (candidate or admin cancels)
 *   confirmed → no_show     (candidate didn't show)
 *   confirmed → expired     (scheduled time passed without completion, via cron)
 */

import { ContractError } from "./index";

/** All valid interview booking statuses */
export const INTERVIEW_BOOKING_STATUSES = ["confirmed", "completed", "cancelled", "no_show", "expired"] as const;

export type InterviewBookingStatus = (typeof INTERVIEW_BOOKING_STATUSES)[number];

/** Terminal statuses — no further transitions allowed */
export const TERMINAL_BOOKING_STATUSES: InterviewBookingStatus[] = ["completed", "cancelled", "no_show", "expired"];

/**
 * Valid booking status transitions.
 * Key = current status, Value = array of allowed next statuses.
 */
const BOOKING_TRANSITIONS: Record<InterviewBookingStatus, InterviewBookingStatus[]> = {
  confirmed: ["completed", "cancelled", "no_show", "expired"],
  completed: [],
  cancelled: [],
  no_show: [],
  expired: [],
};

/**
 * Check if a booking status transition is valid.
 */
export function isValidBookingTransition(from: InterviewBookingStatus, to: InterviewBookingStatus): boolean {
  return BOOKING_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Assert that a booking status transition is valid.
 * Throws ContractError if the transition is not allowed.
 */
export function assertValidBookingTransition(from: InterviewBookingStatus, to: InterviewBookingStatus): void {
  if (!isValidBookingTransition(from, to)) {
    throw new ContractError(
      `Invalid booking status transition: ${from} → ${to}. Allowed: [${BOOKING_TRANSITIONS[from]?.join(", ") || "none"}]`,
      "precondition",
    );
  }
}

/**
 * Assert that a booking is in the confirmed status (the only mutable state).
 * Use before attempting any status change.
 */
export function assertBookingIsConfirmed(status: InterviewBookingStatus): void {
  if (status !== "confirmed") {
    throw new ContractError(`Booking cannot be modified: already in terminal status '${status}'.`, "precondition");
  }
}
