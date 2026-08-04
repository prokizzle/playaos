/**
 * Summer camp event date and capacity field validators.
 */

import { requires } from "../index";

// =============================================================================
// EVENT VALIDATION
// =============================================================================

/**
 * Assert event dates are valid
 */
export function assertValidEventDates(startDate: string, endDate: string): void {
  const start = new Date(startDate);
  const end = new Date(endDate);

  requires(!Number.isNaN(start.getTime()), "Invalid start date");
  requires(!Number.isNaN(end.getTime()), "Invalid end date");
  requires(start <= end, "Start date must be before or equal to end date");
}

/**
 * Assert max attendees is valid
 */
export function assertValidMaxAttendees(max: number | null): void {
  if (max === null) return;
  requires(Number.isInteger(max), "Max attendees must be an integer");
  requires(max > 0, "Max attendees must be positive");
  requires(max <= 100, "Max attendees seems unreasonably high (max 100)");
}
