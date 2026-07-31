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

/**
 * Named accessors for each profile status — prefer these over bare string
 * literals at call sites (`PROFILE_STATUS.active` vs `"active"`).
 */
export const PROFILE_STATUS = {
  registered: "registered",
  pending: "pending",
  invite_sent: "invite_sent",
  interview_scheduled: "interview_scheduled",
  interviewed: "interviewed",
  approved: "approved",
  waitlisted: "waitlisted",
  active: "active",
  rejected: "rejected",
  inactive: "inactive",
} as const satisfies { [K in ProfileStatus]: K };

/**
 * Statuses that unlock member/admin portal access and count toward plan caps.
 * Keep in lockstep with `@playa-os/db` MEMBER_CAP_STATUSES / ADMIN_CAP_STATUSES.
 */
export const MEMBER_ACCESS_STATUSES = [PROFILE_STATUS.approved, PROFILE_STATUS.active] as const;

/** Terminal statuses - no further transitions allowed */
export const TERMINAL_PROFILE_STATUSES: ProfileStatus[] = [PROFILE_STATUS.rejected];

/** True when status grants portal access / counts toward member+admin caps. */
export function hasMemberAccessStatus(status: string | null | undefined): boolean {
  return status != null && (MEMBER_ACCESS_STATUSES as readonly string[]).includes(status);
}

/**
 * Valid status transitions.
 * Key = current status, Value = array of allowed next statuses.
 */
export const PROFILE_TRANSITIONS: Record<ProfileStatus, ProfileStatus[]> = {
  registered: [PROFILE_STATUS.pending],
  pending: [PROFILE_STATUS.invite_sent, PROFILE_STATUS.approved, PROFILE_STATUS.waitlisted, PROFILE_STATUS.rejected],
  invite_sent: [
    PROFILE_STATUS.interview_scheduled,
    PROFILE_STATUS.interviewed,
    PROFILE_STATUS.approved,
    PROFILE_STATUS.waitlisted,
    PROFILE_STATUS.rejected,
  ],
  interview_scheduled: [
    PROFILE_STATUS.interviewed,
    PROFILE_STATUS.approved,
    PROFILE_STATUS.waitlisted,
    PROFILE_STATUS.rejected,
  ],
  interviewed: [PROFILE_STATUS.approved, PROFILE_STATUS.waitlisted, PROFILE_STATUS.rejected],
  waitlisted: [PROFILE_STATUS.approved, PROFILE_STATUS.rejected],
  approved: [PROFILE_STATUS.active],
  active: [PROFILE_STATUS.approved, PROFILE_STATUS.inactive],
  rejected: [],
  inactive: [PROFILE_STATUS.active],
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
  if (!isValidProfileTransition(status, PROFILE_STATUS.active)) {
    return {
      allowed: false,
      reason: `Cannot activate from status: ${status}. Profile must be approved or inactive.`,
    };
  }
  return { allowed: true };
}
