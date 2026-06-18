/**
 * Design by Contract: Member Attendance Response
 *
 * Encodes the allowed values and invariants for member_camp_years.attendance_response.
 *
 * DB constraint (migration 00181):
 *   CHECK (attendance_response IN ('attending', 'not_attending', 'undecided'));
 *
 * Semantics:
 * - "attending"      → member is planning to camp this year
 * - "not_attending"  → member is explicitly not camping this year
 * - "undecided"      → member has answered the gate but hasn't decided yet
 *
 * Gate behavior:
 * - The onboarding gate is considered satisfied once attendance_response is
 *   any non-null value (attending / not_attending / undecided).
 * - Features that truly depend on attendance should treat only
 *   attendance_response === "attending" as attending this year.
 */

import { ContractError } from "./index";

export const ATTENDANCE_RESPONSES = ["attending", "not_attending", "undecided"] as const;

export type AttendanceResponse = (typeof ATTENDANCE_RESPONSES)[number];

const ATTENDANCE_RESPONSE_SET = new Set<string>(ATTENDANCE_RESPONSES);

/**
 * Check if a raw string is a valid attendance response.
 */
export function isValidAttendanceResponse(value: string): value is AttendanceResponse {
  return ATTENDANCE_RESPONSE_SET.has(value);
}

/**
 * Assert that a raw string is a valid attendance response.
 */
export function assertValidAttendanceResponse(value: string): asserts value is AttendanceResponse {
  if (!isValidAttendanceResponse(value)) {
    throw new ContractError(
      `Invalid attendance response: ${value}. Must be one of: ${ATTENDANCE_RESPONSES.join(", ")}`,
      "precondition",
    );
  }
}

/**
 * Whether a member has answered the attendance gate.
 *
 * Gate semantics:
 * - unanswered: response is null/undefined
 * - answered: any of attending / not_attending / undecided
 */
export function hasAnsweredAttendance(response: AttendanceResponse | null | undefined): response is AttendanceResponse {
  return response !== null && response !== undefined;
}

/**
 * Assert that the attendance gate has been answered.
 */
export function assertAttendanceGateSatisfied(
  response: AttendanceResponse | null | undefined,
): asserts response is AttendanceResponse {
  if (!hasAnsweredAttendance(response)) {
    throw new ContractError("Attendance response is required to proceed", "precondition");
  }
}

/**
 * Whether the member is considered "attending this year".
 *
 * Mirrors member_current_year.is_attending_this_year, which is derived from
 * attendance_response = 'attending' (see migration 00181).
 */
export function isAttending(response: AttendanceResponse | null | undefined): boolean {
  return response === "attending";
}

/**
 * Whether the member has explicitly opted OUT of camp this year.
 *
 * Distinct from `!isAttending(...)`: an unanswered or "undecided" response is neither
 * attending nor not-attending. Only an explicit "not_attending" returns true. Used to
 * skip camp-prep gates for members who said they aren't coming (see member layout).
 */
export function isNotAttending(response: AttendanceResponse | null | undefined): boolean {
  return response === "not_attending";
}
