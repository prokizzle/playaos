/**
 * Application Status State Machine
 *
 * Defines valid status transitions for applications and profiles.
 * Enforces the application workflow at runtime.
 *
 * Flow:
 *   draft → pending (applicant submits)
 *   pending → invite_sent (admin sends interview invite)
 *   invite_sent → interview_scheduled (applicant books slot)
 *   interview_scheduled → interviewed (interview completed)
 *   interviewed → approved | waitlisted | rejected (admin decision)
 *
 * Special transitions:
 *   - pending → approved | waitlisted | rejected (skip interview)
 *   - invite_sent → interviewed (mark complete without scheduling)
 *   - waitlisted → approved (off waitlist when spot opens)
 *   - {pending, invite_sent, interview_scheduled, interviewed, waitlisted} → spam (mark junk; terminal)
 */

import { ContractError, requires } from "./index";

/** All valid application statuses */
export const APPLICATION_STATUSES = [
  "draft",
  "pending",
  "invite_sent",
  "interview_scheduled",
  "interviewed",
  "approved",
  "waitlisted",
  "rejected",
  "spam",
] as const;

export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];
const APPLICATION_STATUS_SET = new Set<string>(APPLICATION_STATUSES);

/** Terminal statuses - no further transitions allowed */
export const TERMINAL_STATUSES: ApplicationStatus[] = ["approved", "rejected", "spam"];

/** Decision statuses - represent final admin decisions */
export const DECISION_STATUSES: ApplicationStatus[] = ["approved", "waitlisted", "rejected"];

/**
 * Valid status transitions.
 * Key = current status, Value = array of allowed next statuses.
 */
const APPLICATION_TRANSITIONS: Record<ApplicationStatus, ApplicationStatus[]> = {
  draft: ["pending"],
  pending: ["invite_sent", "approved", "waitlisted", "rejected", "spam"],
  invite_sent: ["interview_scheduled", "interviewed", "approved", "waitlisted", "rejected", "spam"],
  interview_scheduled: ["invite_sent", "interviewed", "approved", "waitlisted", "rejected", "spam"],
  interviewed: ["approved", "waitlisted", "rejected", "spam"],
  approved: [], // Terminal
  waitlisted: ["approved", "rejected", "spam"], // Can be taken off waitlist
  rejected: [], // Terminal
  spam: [], // Terminal
};

/**
 * Check if a status transition is valid.
 */
export function isValidTransition(from: ApplicationStatus, to: ApplicationStatus): boolean {
  return APPLICATION_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Assert that a status transition is valid.
 * Throws ContractError if the transition is not allowed.
 */
export function assertValidTransition(from: ApplicationStatus | null, to: ApplicationStatus): void {
  // Allow any transition from null (new record)
  if (from === null) return;

  if (!isValidTransition(from, to)) {
    throw new ContractError(
      `Invalid application status transition: ${from} → ${to}. Allowed: [${APPLICATION_TRANSITIONS[from]?.join(", ") || "none"}]`,
      "precondition",
    );
  }
}

/**
 * Assert that an application is not in a terminal status.
 * Use before attempting any status change.
 */
export function assertNotTerminal(status: ApplicationStatus | null): void {
  if (status && TERMINAL_STATUSES.includes(status)) {
    throw new ContractError(
      `Application is in terminal status: ${status}. No further changes allowed.`,
      "precondition",
    );
  }
}

/**
 * Assert that a status is a valid ApplicationStatus.
 */
export function assertValidStatus(status: string): asserts status is ApplicationStatus {
  requires(
    APPLICATION_STATUS_SET.has(status),
    `Invalid application status: ${status}. Valid statuses: [${APPLICATION_STATUSES.join(", ")}]`,
  );
}

/**
 * Get all statuses that can transition to the given status.
 * Useful for querying applications that can be moved to a target status.
 */
export function getStatusesThatCanTransitionTo(target: ApplicationStatus): ApplicationStatus[] {
  return APPLICATION_STATUSES.filter((status) => APPLICATION_TRANSITIONS[status]?.includes(target));
}

/**
 * Get the next possible statuses from the current status.
 */
export function getNextPossibleStatuses(current: ApplicationStatus): ApplicationStatus[] {
  return APPLICATION_TRANSITIONS[current] ?? [];
}

/**
 * Check if an application can be approved.
 * Includes business rules beyond just status transitions.
 */
export function canApprove(
  status: ApplicationStatus,
  agreesToPrinciples: boolean | null,
): { allowed: boolean; reason?: string } {
  if (TERMINAL_STATUSES.includes(status)) {
    return { allowed: false, reason: `Application already has terminal status: ${status}` };
  }

  if (!agreesToPrinciples) {
    return { allowed: false, reason: "Applicant has not agreed to camp principles" };
  }

  if (!isValidTransition(status, "approved")) {
    return {
      allowed: false,
      reason: `Cannot approve from status: ${status}. Must be one of: [${getStatusesThatCanTransitionTo("approved").join(", ")}]`,
    };
  }

  return { allowed: true };
}

/**
 * Check if an interview invite can be sent.
 */
export function canSendInterviewInvite(status: ApplicationStatus): { allowed: boolean; reason?: string } {
  if (!isValidTransition(status, "invite_sent")) {
    return {
      allowed: false,
      reason: `Cannot send vibe check invite from status: ${status}. Application must be pending.`,
    };
  }

  return { allowed: true };
}

/**
 * Check if an interview can be marked complete.
 */
export function canMarkInterviewComplete(status: ApplicationStatus): { allowed: boolean; reason?: string } {
  if (!isValidTransition(status, "interviewed")) {
    return {
      allowed: false,
      reason: `Cannot mark vibe check complete from status: ${status}. Must have invite sent or be scheduled.`,
    };
  }

  return { allowed: true };
}
