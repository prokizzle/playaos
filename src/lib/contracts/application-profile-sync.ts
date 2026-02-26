/**
 * Application ↔ Profile Status Sync Invariant
 *
 * Defines the valid (application_status, profile_status) pairs.
 * When both statuses are updated together in a transaction,
 * the result must be one of these valid pairs.
 *
 * Valid pairs:
 *   (draft, registered)           ← initial state
 *   (pending, pending)            ← applicant submits
 *   (invite_sent, invite_sent)    ← admin sends interview invite
 *   (interview_scheduled, interview_scheduled)  ← applicant books slot
 *   (interviewed, interviewed)    ← interview completed
 *   (approved, approved)          ← admin approves
 *   (approved, active)            ← post-payment activation
 *   (waitlisted, waitlisted)      ← admin waitlists
 *   (rejected, rejected)          ← admin rejects
 */

import type { ApplicationStatus } from "./application-status";
import { ContractError } from "./index";
import type { ProfileStatus } from "./profile-status";

/** All valid (application_status, profile_status) pairs */
export const VALID_STATUS_PAIRS: readonly [ApplicationStatus, ProfileStatus][] = [
  ["draft", "registered"],
  ["pending", "pending"],
  ["invite_sent", "invite_sent"],
  ["interview_scheduled", "interview_scheduled"],
  ["interviewed", "interviewed"],
  ["approved", "approved"],
  ["approved", "active"],
  ["waitlisted", "waitlisted"],
  ["rejected", "rejected"],
] as const;

/**
 * Check if an (application_status, profile_status) pair is valid.
 */
export function isValidStatusPair(appStatus: string, profileStatus: string): boolean {
  return VALID_STATUS_PAIRS.some(([a, p]) => a === appStatus && p === profileStatus);
}

/**
 * Assert that application and profile statuses are in sync.
 * Throws ContractError with type "invariant" if the pair is invalid.
 *
 * Use as a postcondition after any transaction that updates both statuses.
 */
export function assertApplicationProfileSync(appStatus: string, profileStatus: string): void {
  if (!isValidStatusPair(appStatus, profileStatus)) {
    const validPairs = VALID_STATUS_PAIRS.map(([a, p]) => `(${a}, ${p})`).join(", ");
    throw new ContractError(
      `Application/profile status desync: (${appStatus}, ${profileStatus}) is not a valid pair. Valid pairs: [${validPairs}]`,
      "invariant",
    );
  }
}
