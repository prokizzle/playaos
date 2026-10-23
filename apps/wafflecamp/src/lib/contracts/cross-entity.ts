import { ContractError } from "./index";
import type { ScholarshipStatus } from "./scholarship-status";

/**
 * Cross-entity invariant: a scholarship marked as "used" must have a corresponding
 * succeeded payment. Enforces consistency between the scholarship and payment state machines.
 *
 * @param scholarshipStatus - The current scholarship status, or null if no scholarship
 * @param hasSucceededPayment - Whether the member has at least one succeeded payment
 */
export function assertScholarshipPaymentConsistency(
  scholarshipStatus: ScholarshipStatus | null,
  hasSucceededPayment: boolean,
): void {
  if (scholarshipStatus === "used" && !hasSucceededPayment) {
    throw new ContractError("Cannot mark scholarship as used: member has no succeeded payment", "precondition");
  }
}
