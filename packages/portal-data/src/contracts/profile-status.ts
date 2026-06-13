/**
 * Profile Status State Machine
 *
 * Defines valid status transitions for member profiles.
 * Enforces the membership lifecycle at runtime.
 *
 * Flow:
 *   registered → pending                    (applicant submits application)
 *   pending → invite_sent | approved | waitlisted | rejected  (admin action)
 *   invite_sent → interview_scheduled | interviewed | approved | waitlisted | rejected
 *   interview_scheduled → interviewed | approved | waitlisted | rejected
 *   interviewed → approved | waitlisted | rejected
 *   waitlisted → approved | rejected        (off waitlist)
 *   approved → active                       (payment received)
 *   active → approved | inactive            (refund rollback or admin deactivates)
 *   inactive → active                       (admin reactivates)
 *   rejected → []                           (terminal)
 */

import { ContractError, requires } from "./index";

/** All valid profile statuses */
export const PROFILE_STATUSES = [
  "registered",
  "pending",
  "invite_sent",
  "interview_scheduled",
  "interviewed",
  "approved",
  "waitlisted",
  "active",
  "rejected",
  "inactive",
] as const;

export type ProfileStatus = (typeof PROFILE_STATUSES)[number];
const PROFILE_STATUS_SET = new Set<string>(PROFILE_STATUSES);

/** Terminal statuses - no further transitions allowed */
export const TERMINAL_PROFILE_STATUSES: ProfileStatus[] = ["rejected"];

/**
 * Valid status transitions.
 * Key = current status, Value = array of allowed next statuses.
 */
export const PROFILE_TRANSITIONS: Record<ProfileStatus, ProfileStatus[]> = {
  registered: ["pending"],
  pending: ["invite_sent", "approved", "waitlisted", "rejected"],
  invite_sent: ["interview_scheduled", "interviewed", "approved", "waitlisted", "rejected"],
  interview_scheduled: ["interviewed", "approved", "waitlisted", "rejected"],
  interviewed: ["approved", "waitlisted", "rejected"],
  waitlisted: ["approved", "rejected"],
  approved: ["active"],
  active: ["approved", "inactive"],
  rejected: [],
  inactive: ["active"],
};

/**
 * Check if a profile status transition is valid.
 */
export function isValidProfileTransition(from: ProfileStatus, to: ProfileStatus): boolean {
  return PROFILE_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Assert that a profile status transition is valid.
 * Throws ContractError if the transition is not allowed.
 */
export function assertValidProfileTransition(from: ProfileStatus | null, to: ProfileStatus): void {
  if (from === null) return;

  if (!isValidProfileTransition(from, to)) {
    throw new ContractError(
      `Invalid profile status transition: ${from} → ${to}. Allowed: [${PROFILE_TRANSITIONS[from]?.join(", ") || "none"}]`,
      "precondition",
    );
  }
}

/**
 * Assert that a status string is a valid ProfileStatus.
 */
export function assertValidProfileStatus(status: string): asserts status is ProfileStatus {
  requires(
    PROFILE_STATUS_SET.has(status),
    `Invalid profile status: ${status}. Valid statuses: [${PROFILE_STATUSES.join(", ")}]`,
  );
}

/**
 * Check if a profile can be activated (status must be "approved").
 */
export function canActivate(status: ProfileStatus): { allowed: boolean; reason?: string } {
  if (!isValidProfileTransition(status, "active")) {
    return {
      allowed: false,
      reason: `Cannot activate from status: ${status}. Profile must be approved or inactive.`,
    };
  }
  return { allowed: true };
}
