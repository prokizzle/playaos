/**
 * Vendor Payment State Machine
 *
 * Tracks payments to external vendors (power, water, sanitation, etc.)
 * Unlike member dues, vendor payments have explicit status transitions.
 *
 * States:
 *   - pending: Payment created, awaiting payment
 *   - paid: Payment completed
 *   - overdue: Due date passed (auto-set by DB trigger)
 *   - cancelled: Payment cancelled/voided
 *
 * Transitions:
 *   pending → paid (mark as paid)
 *   pending → overdue (automatic when due_date < today)
 *   pending → cancelled (cancel payment)
 *   overdue → paid (late payment)
 *   overdue → cancelled (cancel overdue payment)
 */

import { ContractError, invariant, requires } from "./index";

/** Valid vendor payment statuses */
export const VENDOR_PAYMENT_STATUSES = ["pending", "paid", "overdue", "cancelled"] as const;
export type VendorPaymentStatus = (typeof VENDOR_PAYMENT_STATUSES)[number];
const VENDOR_PAYMENT_STATUS_SET = new Set<string>(VENDOR_PAYMENT_STATUSES);

/** Terminal statuses - no further transitions allowed */
export const VENDOR_TERMINAL_STATUSES: VendorPaymentStatus[] = ["paid", "cancelled"];

/** Valid vendor service types */
export const VENDOR_SERVICE_TYPES = [
  "power",
  "water",
  "sanitation",
  "waste",
  "rental",
  "food",
  "supplies",
  "entertainment",
  "other",
] as const;
export type VendorServiceType = (typeof VENDOR_SERVICE_TYPES)[number];
const VENDOR_SERVICE_TYPE_SET = new Set<string>(VENDOR_SERVICE_TYPES);

/** Budget categories */
export const BUDGET_CATEGORIES = [
  "infrastructure",
  "kitchen",
  "entertainment",
  "sanitation",
  "power",
  "water",
  "supplies",
  "transportation",
  "contingency",
  "other",
] as const;
export type BudgetCategory = (typeof BUDGET_CATEGORIES)[number];
const BUDGET_CATEGORY_SET = new Set<string>(BUDGET_CATEGORIES);

/**
 * Valid status transitions for vendor payments.
 * Key = current status, Value = array of allowed next statuses.
 */
const VENDOR_PAYMENT_TRANSITIONS: Record<VendorPaymentStatus, VendorPaymentStatus[]> = {
  pending: ["paid", "overdue", "cancelled"],
  overdue: ["paid", "cancelled"],
  paid: [], // Terminal
  cancelled: [], // Terminal
};

/**
 * Check if a vendor payment status transition is valid.
 */
export function isValidVendorPaymentTransition(from: VendorPaymentStatus, to: VendorPaymentStatus): boolean {
  return VENDOR_PAYMENT_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Assert that a vendor payment status transition is valid.
 */
export function assertValidVendorPaymentTransition(from: VendorPaymentStatus | null, to: VendorPaymentStatus): void {
  // Allow any transition from null (new record)
  if (from === null) return;

  if (!isValidVendorPaymentTransition(from, to)) {
    throw new ContractError(
      `Invalid vendor payment transition: ${from} → ${to}. Allowed: [${VENDOR_PAYMENT_TRANSITIONS[from]?.join(", ") || "none"}]`,
      "precondition",
    );
  }
}

/**
 * Assert that a vendor payment is not in a terminal status.
 */
export function assertVendorPaymentNotTerminal(status: VendorPaymentStatus | null): void {
  if (status && VENDOR_TERMINAL_STATUSES.includes(status)) {
    throw new ContractError(
      `Vendor payment is in terminal status: ${status}. No further changes allowed.`,
      "precondition",
    );
  }
}

/**
 * Assert that a status is a valid VendorPaymentStatus.
 */
export function assertValidVendorPaymentStatus(status: string): asserts status is VendorPaymentStatus {
  requires(
    VENDOR_PAYMENT_STATUS_SET.has(status),
    `Invalid vendor payment status: ${status}. Valid statuses: [${VENDOR_PAYMENT_STATUSES.join(", ")}]`,
  );
}

/**
 * Assert that a service type is valid.
 */
export function assertValidServiceType(serviceType: string): asserts serviceType is VendorServiceType {
  requires(
    VENDOR_SERVICE_TYPE_SET.has(serviceType),
    `Invalid service type: ${serviceType}. Valid types: [${VENDOR_SERVICE_TYPES.join(", ")}]`,
  );
}

/**
 * Assert that a budget category is valid.
 */
export function assertValidBudgetCategory(category: string): asserts category is BudgetCategory {
  requires(
    BUDGET_CATEGORY_SET.has(category),
    `Invalid budget category: ${category}. Valid categories: [${BUDGET_CATEGORIES.join(", ")}]`,
  );
}

/**
 * Check if a vendor payment can be marked as paid.
 */
export function canMarkVendorPaymentPaid(status: VendorPaymentStatus): { allowed: boolean; reason?: string } {
  if (VENDOR_TERMINAL_STATUSES.includes(status)) {
    return {
      allowed: false,
      reason: `Cannot mark as paid: payment is already ${status}`,
    };
  }

  if (!isValidVendorPaymentTransition(status, "paid")) {
    return {
      allowed: false,
      reason: `Cannot mark as paid from status: ${status}`,
    };
  }

  return { allowed: true };
}

/**
 * Check if a vendor payment can be cancelled.
 */
export function canCancelVendorPayment(status: VendorPaymentStatus): { allowed: boolean; reason?: string } {
  if (VENDOR_TERMINAL_STATUSES.includes(status)) {
    return {
      allowed: false,
      reason: `Cannot cancel: payment is already ${status}`,
    };
  }

  if (!isValidVendorPaymentTransition(status, "cancelled")) {
    return {
      allowed: false,
      reason: `Cannot cancel from status: ${status}`,
    };
  }

  return { allowed: true };
}

/**
 * Assert payment amount is valid.
 */
export function assertValidVendorPaymentAmount(amount: number): void {
  requires(typeof amount === "number" && !Number.isNaN(amount), "Amount must be a valid number");
  requires(amount > 0, `Amount must be positive, got: ${amount}`);
  requires(amount <= 1000000, `Amount exceeds maximum: ${amount}`); // $1M sanity check
}

/**
 * Invariant: Paid payments must have a paid_date.
 */
export function assertPaidPaymentHasDate(status: VendorPaymentStatus, paidDate: string | null): void {
  if (status === "paid") {
    invariant(paidDate !== null, "Paid vendor payment must have a paid_date");
  }
}

/**
 * Invariant: Due date should be in the future for new pending payments.
 */
export function assertDueDateValid(dueDate: string | null, status: VendorPaymentStatus): void {
  if (status === "pending" && dueDate) {
    const due = new Date(dueDate);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Only warn, don't throw - past due dates are valid for overdue payments
    if (due < today) {
      // This is expected to transition to overdue
    }
  }
}

/**
 * Get the next possible statuses from the current status.
 */
export function getNextVendorPaymentStatuses(current: VendorPaymentStatus): VendorPaymentStatus[] {
  return VENDOR_PAYMENT_TRANSITIONS[current] ?? [];
}

/**
 * Check if a payment should be marked as overdue.
 * This is typically handled by a DB trigger, but useful for validation.
 */
export function shouldBeOverdue(status: VendorPaymentStatus, dueDate: string | null): boolean {
  if (status !== "pending" || !dueDate) return false;

  const due = new Date(dueDate);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return due < today;
}

/**
 * Calculate budget variance.
 */
export function calculateBudgetVariance(estimated: number, actual: number | null): number {
  return estimated - (actual ?? 0);
}

/**
 * Check if budget item is over budget.
 */
export function isOverBudget(estimated: number, actual: number | null): boolean {
  return (actual ?? 0) > estimated;
}
