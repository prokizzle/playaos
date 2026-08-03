/**
 * Shift Signup Status State Machine
 *
 * Defines valid status transitions for the shift_signups table.
 * Signups are created directly as confirmed (skipping signed_up in admin-assigned flows).
 * Member self-signups start as signed_up and require admin confirmation.
 *
 * Flow:
 *   signed_up → confirmed (admin confirms member self-signup)
 *   signed_up → no_show  (member didn't show, admin marks before confirming)
 *   confirmed → completed (shift ended, member fulfilled obligation)
 *   confirmed → no_show  (member didn't show up)
 */

import { ContractError } from "./index";

/** All valid shift signup statuses */
export const SHIFT_SIGNUP_STATUSES = ["signed_up", "confirmed", "completed", "no_show"] as const;

export type ShiftSignupStatus = (typeof SHIFT_SIGNUP_STATUSES)[number];

/** Terminal statuses — no further transitions allowed */
export const TERMINAL_SIGNUP_STATUSES: ShiftSignupStatus[] = ["completed", "no_show"];

/**
 * Statuses that count toward a member's shift quota (PLA-372).
 *
 * `completed` is the fulfilled end state ("shift ended, member fulfilled
 * obligation") and must count. `confirmed` is work the admin has committed the
 * member to and counts as on-track.
 *
 * Excluded: `no_show` — the member did not work the shift, so it cannot satisfy
 * an obligation; and `signed_up` — self-signup awaiting admin confirmation, which
 * is intent rather than committed work.
 */
export const QUOTA_COUNTING_STATUSES = ["confirmed", "completed"] as const satisfies readonly ShiftSignupStatus[];

export type QuotaCountingStatus = (typeof QUOTA_COUNTING_STATUSES)[number];

/** True when a signup status counts toward the member's shift quota. */
export function countsTowardShiftQuota(status: string | null | undefined): status is QuotaCountingStatus {
  return QUOTA_COUNTING_STATUSES.some((s) => s === status);
}

/**
 * Valid signup status transitions.
 * Key = current status, Value = array of allowed next statuses.
 */
const SIGNUP_TRANSITIONS: Record<ShiftSignupStatus, ShiftSignupStatus[]> = {
  signed_up: ["confirmed", "no_show"],
  confirmed: ["completed", "no_show"],
  completed: [],
  no_show: [],
};

/**
 * Check if a signup status transition is valid.
 */
export function isValidSignupTransition(from: ShiftSignupStatus, to: ShiftSignupStatus): boolean {
  return SIGNUP_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Assert that a signup status transition is valid.
 * Throws ContractError if the transition is not allowed.
 */
export function assertValidSignupTransition(from: ShiftSignupStatus, to: ShiftSignupStatus): void {
  if (!isValidSignupTransition(from, to)) {
    throw new ContractError(
      `Invalid shift signup status transition: ${from} → ${to}. Allowed: [${SIGNUP_TRANSITIONS[from]?.join(", ") || "none"}]`,
      "precondition",
    );
  }
}
