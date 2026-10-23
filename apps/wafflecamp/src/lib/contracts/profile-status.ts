/**
 * Profile Status State Machine
 *
 * Defines valid status transitions for member profiles.
 * Enforces the membership lifecycle at runtime.
 *
 * Flow:
 *   registered → pending | invite_sent | active | waitlisted | rejected  (submit or admin action)
 *   pending → invite_sent | active | waitlisted | rejected  (admin action)
 *   invite_sent → interview_scheduled | interviewed | active | waitlisted | rejected
 *   interview_scheduled → invite_sent | interviewed | active | waitlisted | rejected
 *   interviewed → active | waitlisted | rejected
 *   waitlisted → active | rejected        (off waitlist)
 *   active → inactive                     (admin deactivates)
 *   inactive → active                     (admin reactivates)
 *   rejected → []                         (terminal)
 */

import { ContractError, requires } from "./index";

/** All valid profile statuses */
export const PROFILE_STATUSES = [
  "registered",
  "pending",
  "invite_sent",
  "interview_scheduled",
  "interviewed",
  "waitlisted",
  "active",
  "rejected",
  "inactive",
] as const;

export type ProfileStatus = (typeof PROFILE_STATUSES)[number];

/** Terminal statuses - no further transitions allowed */
export const TERMINAL_PROFILE_STATUSES: ProfileStatus[] = ["rejected"];

/**
 * Valid status transitions.
 * Key = current status, Value = array of allowed next statuses.
 */
export const PROFILE_TRANSITIONS: Record<ProfileStatus, ProfileStatus[]> = {
  registered: ["pending", "invite_sent", "active", "waitlisted", "rejected"],
  pending: ["invite_sent", "active", "waitlisted", "rejected"],
  // invite_sent → invite_sent mirrors the application self-loop (invite resend).
  invite_sent: ["invite_sent", "interview_scheduled", "interviewed", "active", "waitlisted", "rejected"],
  interview_scheduled: ["invite_sent", "interviewed", "active", "waitlisted", "rejected"],
  interviewed: ["active", "waitlisted", "rejected"],
  waitlisted: ["active", "rejected"],
  active: ["inactive"],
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
    PROFILE_STATUSES.includes(status as ProfileStatus),
    `Invalid profile status: ${status}. Valid statuses: [${PROFILE_STATUSES.join(", ")}]`,
  );
}
