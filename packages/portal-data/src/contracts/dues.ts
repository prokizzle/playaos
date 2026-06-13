/**
 * Dues & Payment Contracts
 *
 * Unlike application status, payment status is COMPUTED from payment totals,
 * not stored as an explicit state. These contracts enforce business rules
 * around payments and member activation.
 *
 * Dues Types:
 *   - base_dues: Required for all members (sliding scale)
 *   - rv_30amp: Required if member owns RV with 30amp
 *   - rv_50amp: Required if member owns RV with 50amp
 *   - donation: Optional additional contribution
 *
 * Member Activation:
 *   Profile status "approved" + has_paid_base_dues → auto-activate to "active"
 */

import { ContractError, invariant, requires } from "./index";

/** Valid dues types */
export const DUES_TYPES = ["base_dues", "rv_30amp", "rv_50amp", "donation"] as const;
export type DuesType = (typeof DUES_TYPES)[number];
const DUES_TYPE_SET = new Set<string>(DUES_TYPES);

/** RV-specific dues types */
export const RV_DUES_TYPES: DuesType[] = ["rv_30amp", "rv_50amp"];

/** Valid payment methods */
export const PAYMENT_METHODS = ["givebutter", "manual", "cash", "check", "venmo", "zelle", "other"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** Valid payment statuses (for individual payment records) */
export const PAYMENT_STATUSES = ["pending", "succeeded", "failed", "refunded"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
const PAYMENT_STATUS_SET = new Set<string>(PAYMENT_STATUSES);

/** Computed payment status (derived from payment totals) */
export const COMPUTED_PAYMENT_STATUSES = ["unpaid", "partial", "paid"] as const;
export type ComputedPaymentStatus = (typeof COMPUTED_PAYMENT_STATUSES)[number];

/**
 * Valid payment status transitions
 *
 * pending → succeeded (payment completed)
 * pending → failed (payment failed)
 * succeeded → refunded (payment refunded)
 * failed → pending (retry payment)
 * refunded → (terminal)
 */
export const PAYMENT_TRANSITIONS: Record<PaymentStatus, PaymentStatus[]> = {
  pending: ["succeeded", "failed"],
  succeeded: ["refunded"],
  failed: ["pending"], // Can retry
  refunded: [], // Terminal state
};

/**
 * Check if a payment status transition is valid.
 */
export function isValidPaymentTransition(from: PaymentStatus, to: PaymentStatus): boolean {
  if (from === to) return true;
  return PAYMENT_TRANSITIONS[from].includes(to);
}

/**
 * Assert a payment status transition is valid.
 */
export function assertValidPaymentTransition(from: PaymentStatus | null, to: PaymentStatus): void {
  // New payments can be created in any valid status
  if (from === null) {
    if (!PAYMENT_STATUS_SET.has(to)) {
      throw new ContractError(`Invalid payment status: ${to}`, "precondition");
    }
    return;
  }

  if (from === to) return;

  if (!isValidPaymentTransition(from, to)) {
    throw new ContractError(`Invalid payment status transition from '${from}' to '${to}'`, "precondition");
  }
}

/**
 * Assert that a string is a valid payment status.
 */
export function assertValidPaymentStatus(status: string): asserts status is PaymentStatus {
  if (!PAYMENT_STATUS_SET.has(status)) {
    throw new ContractError(
      `Invalid payment status: ${status}. Must be one of: ${PAYMENT_STATUSES.join(", ")}`,
      "precondition",
    );
  }
}

/**
 * Get the valid next statuses for a payment.
 */
export function getNextPaymentStatuses(current: PaymentStatus): PaymentStatus[] {
  return PAYMENT_TRANSITIONS[current];
}

/**
 * Check if a payment is in a terminal state (no further transitions).
 */
export function isTerminalPaymentStatus(status: PaymentStatus): boolean {
  return PAYMENT_TRANSITIONS[status].length === 0;
}

/** Valid RV amperage values */
export const VALID_RV_AMPERAGES = [30, 50] as const;
export type RvAmperage = (typeof VALID_RV_AMPERAGES)[number];
const VALID_RV_AMPERAGE_SET = new Set<number>(VALID_RV_AMPERAGES);

/**
 * Assert that a dues type is valid.
 */
export function assertValidDuesType(duesType: string): asserts duesType is DuesType {
  requires(DUES_TYPE_SET.has(duesType), `Invalid dues type: ${duesType}. Valid types: [${DUES_TYPES.join(", ")}]`);
}

/**
 * Assert that a payment amount is valid.
 */
export function assertValidPaymentAmount(amount: number): void {
  requires(typeof amount === "number" && !Number.isNaN(amount), "Payment amount must be a valid number");
  requires(amount > 0, `Payment amount must be positive, got: ${amount}`);
  requires(amount <= 100000, `Payment amount exceeds maximum: ${amount}`); // Sanity check
}

/**
 * Assert that RV amperage is valid.
 */
export function assertValidRvAmperage(amperage: number): asserts amperage is RvAmperage {
  requires(
    VALID_RV_AMPERAGE_SET.has(amperage),
    `Invalid RV amperage: ${amperage}. Must be one of: [${VALID_RV_AMPERAGES.join(", ")}]`,
  );
}

/**
 * Get the dues type for an RV based on amperage.
 */
export function getRvDuesType(amperage: RvAmperage): DuesType {
  return amperage === 50 ? "rv_50amp" : "rv_30amp";
}

/**
 * Check if a member can be activated.
 * Returns { allowed: true } or { allowed: false, reason: string }
 */
export function canActivateMember(
  profileStatus: string,
  hasPaidBaseDues: boolean,
  ownsRv: boolean,
  hasPaidRvDues: boolean,
): { allowed: boolean; reason?: string } {
  // Must be in approved status to activate
  if (profileStatus !== "approved") {
    return {
      allowed: false,
      reason: `Member must be in "approved" status to activate, current status: ${profileStatus}`,
    };
  }

  // Must have paid base dues
  if (!hasPaidBaseDues) {
    return {
      allowed: false,
      reason: "Member has not paid base dues",
    };
  }

  // If owns RV, must have paid RV dues
  if (ownsRv && !hasPaidRvDues) {
    return {
      allowed: false,
      reason: "Member owns an RV but has not paid RV dues",
    };
  }

  return { allowed: true };
}

/**
 * Assert that a member can be activated.
 */
export function assertCanActivateMember(
  profileStatus: string,
  hasPaidBaseDues: boolean,
  ownsRv: boolean,
  hasPaidRvDues: boolean,
): void {
  const result = canActivateMember(profileStatus, hasPaidBaseDues, ownsRv, hasPaidRvDues);
  requires(result.allowed, result.reason || "Cannot activate member");
}

/**
 * Invariant: RV owner must have RV dues requirement.
 * Call this after creating/updating an RV shelter.
 */
export function assertRvOwnerHasDuesRequirement(ownsRv: boolean, rvAmperage: number | null): void {
  if (!ownsRv) return; // Not an RV owner, no requirement

  invariant(rvAmperage !== null, "RV owner must have amperage specified");
  invariant(VALID_RV_AMPERAGE_SET.has(rvAmperage), `RV owner has invalid amperage: ${rvAmperage}. Must be 30 or 50.`);
}

/**
 * Calculate expected dues requirements for a member.
 * Returns list of dues types the member should pay.
 */
export function getRequiredDuesTypes(ownsRv: boolean, rvAmperage: RvAmperage | null): DuesType[] {
  const required: DuesType[] = ["base_dues"];

  if (ownsRv && rvAmperage) {
    required.push(getRvDuesType(rvAmperage));
  }

  return required;
}

/**
 * Check if all required dues have been paid.
 */
export function hasMetDuesRequirements(
  ownsRv: boolean,
  rvAmperage: RvAmperage | null,
  hasPaidBaseDues: boolean,
  hasPaidRvDues: boolean,
): { met: boolean; missing: DuesType[] } {
  const missing: DuesType[] = [];

  if (!hasPaidBaseDues) {
    missing.push("base_dues");
  }

  if (ownsRv && rvAmperage && !hasPaidRvDues) {
    missing.push(getRvDuesType(rvAmperage));
  }

  return {
    met: missing.length === 0,
    missing,
  };
}
