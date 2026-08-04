/**
 * Summer camp container processing workflow and inventory verification.
 */

import { ContractError } from "../index";
import type { InventoryCondition } from "../inventory";

// =============================================================================
// CONTAINER PROCESSING WORKFLOW
// =============================================================================

/**
 * Container processing phases during summer camp
 */
export const CONTAINER_PROCESSING_PHASES = [
  "sealed", // Container hasn't been opened yet
  "unpacking", // Currently being unpacked
  "processing", // Items being counted/sorted/repaired
  "repacking", // Being repacked for transport
  "sealed_verified", // Sealed and inventory verified
] as const;
export type ContainerProcessingPhase = (typeof CONTAINER_PROCESSING_PHASES)[number];

/**
 * Valid container processing transitions
 */
export const CONTAINER_PROCESSING_TRANSITIONS: Record<ContainerProcessingPhase, ContainerProcessingPhase[]> = {
  sealed: ["unpacking"],
  unpacking: ["processing"],
  processing: ["repacking"],
  repacking: ["sealed_verified"],
  sealed_verified: ["unpacking"], // Can reopen if needed
};

/**
 * Check if container processing transition is valid
 */
export function isValidContainerProcessingTransition(
  from: ContainerProcessingPhase,
  to: ContainerProcessingPhase,
): boolean {
  if (from === to) return true;
  return CONTAINER_PROCESSING_TRANSITIONS[from].includes(to);
}

/**
 * Assert container processing transition is valid
 */
export function assertValidContainerProcessingTransition(
  from: ContainerProcessingPhase | null,
  to: ContainerProcessingPhase,
): void {
  if (from === null) return;
  if (from === to) return;

  if (!isValidContainerProcessingTransition(from, to)) {
    throw new ContractError(`Invalid container processing transition from '${from}' to '${to}'`, "precondition");
  }
}

/**
 * Assert valid container processing phase
 */
export function assertValidContainerProcessingPhase(phase: string): asserts phase is ContainerProcessingPhase {
  if (!CONTAINER_PROCESSING_PHASES.includes(phase as ContainerProcessingPhase)) {
    throw new ContractError(
      `Invalid container processing phase: ${phase}. Must be one of: ${CONTAINER_PROCESSING_PHASES.join(", ")}`,
      "precondition",
    );
  }
}

// =============================================================================
// INVENTORY VERIFICATION
// =============================================================================

export interface InventoryVerificationItem {
  item_id: string;
  expected_quantity: number;
  actual_quantity: number | null;
  condition: InventoryCondition | null;
  verified_by: string | null;
  verified_at: string | null;
  notes: string | null;
}

/**
 * Check if item has been verified
 */
export function isItemVerified(item: InventoryVerificationItem): boolean {
  return item.actual_quantity !== null && item.verified_by !== null;
}

/**
 * Check if item has quantity discrepancy
 */
export function hasQuantityDiscrepancy(item: InventoryVerificationItem): boolean {
  if (item.actual_quantity === null) return false;
  return item.actual_quantity !== item.expected_quantity;
}

/**
 * Calculate quantity difference
 */
export function calculateQuantityDifference(item: InventoryVerificationItem): number | null {
  if (item.actual_quantity === null) return null;
  return item.actual_quantity - item.expected_quantity;
}

/**
 * Assert verification is complete for item
 */
export function assertItemVerified(item: InventoryVerificationItem): void {
  if (!isItemVerified(item)) {
    throw new ContractError(`Item ${item.item_id} has not been verified`, "precondition");
  }
}

// =============================================================================
// CONTAINER INVENTORY SESSION
// =============================================================================

export interface ContainerSession {
  container_location: string;
  processing_phase: ContainerProcessingPhase;
  items_total: number;
  items_verified: number;
  items_with_discrepancy: number;
  started_at: string | null;
  completed_at: string | null;
}

/**
 * Check if container session is complete
 */
export function isContainerSessionComplete(session: ContainerSession): boolean {
  return session.items_verified === session.items_total && session.processing_phase === "sealed_verified";
}

/**
 * Calculate verification progress percentage
 */
export function calculateVerificationProgress(session: ContainerSession): number {
  if (session.items_total === 0) return 100;
  return Math.round((session.items_verified / session.items_total) * 100);
}

/**
 * Check if container can be sealed (all items verified)
 */
export function canSealContainer(session: ContainerSession): { allowed: boolean; reason?: string } {
  if (session.items_verified < session.items_total) {
    const remaining = session.items_total - session.items_verified;
    return {
      allowed: false,
      reason: `${remaining} items still need verification before sealing`,
    };
  }
  if (session.processing_phase !== "repacking") {
    return {
      allowed: false,
      reason: `Container must be in 'repacking' phase to seal (currently: ${session.processing_phase})`,
    };
  }
  return { allowed: true };
}

/**
 * Assert container can be sealed
 */
export function assertCanSealContainer(session: ContainerSession): void {
  const check = canSealContainer(session);
  if (!check.allowed) {
    throw new ContractError(check.reason ?? "Cannot seal container", "precondition");
  }
}
