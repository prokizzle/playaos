/**
 * Scholarship Status State Machine
 *
 * Defines valid status transitions for scholarships.
 * Enforces scholarship lifecycle at runtime.
 *
 * Flow:
 *   assigned → used | expired
 *   used → []          (terminal)
 *   expired → assigned (reactivation; the discount code turns back on after the status write)
 */

import { ContractError, requires } from "./index";

/** All valid scholarship statuses */
export const SCHOLARSHIP_STATUSES = ["assigned", "used", "expired"] as const;

export type ScholarshipStatus = (typeof SCHOLARSHIP_STATUSES)[number];

/**
 * Valid status transitions.
 * Key = current status, Value = array of allowed next statuses.
 */
export const SCHOLARSHIP_TRANSITIONS: Record<ScholarshipStatus, ScholarshipStatus[]> = {
  assigned: ["used", "expired"],
  used: [],
  expired: ["assigned"],
};

/**
 * Check if a scholarship status transition is valid.
 */
export function isValidScholarshipTransition(from: ScholarshipStatus, to: ScholarshipStatus): boolean {
  return SCHOLARSHIP_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Assert that a scholarship status transition is valid.
 * Throws ContractError if the transition is not allowed.
 */
export function assertValidScholarshipTransition(from: ScholarshipStatus | null, to: ScholarshipStatus): void {
  if (from === null) return;

  if (!isValidScholarshipTransition(from, to)) {
    throw new ContractError(
      `Invalid scholarship status transition: ${from} → ${to}. Allowed: [${SCHOLARSHIP_TRANSITIONS[from]?.join(", ") || "none"}]`,
      "precondition",
    );
  }
}

/**
 * Assert that a status string is a valid ScholarshipStatus.
 */
export function assertValidScholarshipStatus(status: string): asserts status is ScholarshipStatus {
  requires(
    SCHOLARSHIP_STATUSES.includes(status as ScholarshipStatus),
    `Invalid scholarship status: ${status}. Valid statuses: [${SCHOLARSHIP_STATUSES.join(", ")}]`,
  );
}

/**
 * Check if a scholarship can be marked as used.
 */
export function canMarkUsed(status: ScholarshipStatus): { allowed: boolean; reason?: string } {
  if (!isValidScholarshipTransition(status, "used")) {
    return {
      allowed: false,
      reason: `Cannot mark as used from status: ${status}. Scholarship must be assigned.`,
    };
  }
  return { allowed: true };
}

/**
 * Check if a scholarship can be expired.
 */
export function canExpire(status: ScholarshipStatus): { allowed: boolean; reason?: string } {
  if (!isValidScholarshipTransition(status, "expired")) {
    return {
      allowed: false,
      reason: `Cannot expire from status: ${status}. Scholarship must be assigned.`,
    };
  }
  return { allowed: true };
}
