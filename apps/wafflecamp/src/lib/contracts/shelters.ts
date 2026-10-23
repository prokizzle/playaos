/**
 * Design by Contract: Shelters, Shelter Assignments, and Pods
 *
 * Defines state machines and business rules for:
 * - Shelter types and RV specifications
 * - Shelter assignment status (join requests)
 * - Ownership and capacity rules
 * - Pod management
 */

import { assertValidRvAmperage, VALID_RV_AMPERAGES } from "./dues";
import { ContractError, requires, requireUUID } from "./index";

// Re-export with backward-compatible name
export { VALID_RV_AMPERAGES as RV_AMPERAGE_OPTIONS };

// =============================================================================
// SHELTER TYPES
// =============================================================================

/**
 * Valid shelter types
 */
export const SHELTER_TYPES = ["rv", "shiftpod", "tent", "hexayurt", "other", "car", "truck", "van", "trailer"] as const;
export type ShelterType = (typeof SHELTER_TYPES)[number];

/**
 * Assert valid shelter type
 */
export function assertValidShelterType(type: string): asserts type is ShelterType {
  if (!SHELTER_TYPES.includes(type as ShelterType)) {
    throw new ContractError(
      `Invalid shelter type: ${type}. Must be one of: ${SHELTER_TYPES.join(", ")}`,
      "precondition",
    );
  }
}

/**
 * Human-readable labels for shelter types (used in admin UI)
 */
export const SHELTER_TYPE_LABELS: Record<ShelterType, string> = {
  rv: "RV (Motorhome)",
  trailer: "Trailer",
  tent: "Tent",
  shiftpod: "Shiftpod",
  hexayurt: "Hexayurt",
  car: "Car",
  truck: "Truck",
  van: "Van",
  other: "Other",
};

/**
 * Display order for shelter types in admin UI
 */
export const SHELTER_TYPE_DISPLAY_ORDER: ShelterType[] = [
  "rv",
  "trailer",
  "shiftpod",
  "tent",
  "hexayurt",
  "car",
  "truck",
  "van",
  "other",
];

/**
 * Shelter types that incur RV fees (require amperage, length specs)
 */
export const RV_SHELTER_TYPES: ShelterType[] = ["rv", "trailer"];

/**
 * Check if shelter type is an RV/trailer (requires additional specs and RV fees)
 */
export function isRvType(type: ShelterType): boolean {
  return RV_SHELTER_TYPES.includes(type);
}

/**
 * Shelter types that typically need power
 */
export const POWERED_SHELTER_TYPES: ShelterType[] = ["rv", "shiftpod", "trailer"];

/**
 * Check if shelter type typically needs power
 */
export function requiresPower(type: ShelterType): boolean {
  return POWERED_SHELTER_TYPES.includes(type);
}

/**
 * Vehicle shelter types (car/truck/van) — may need power and pumping
 */
export const VEHICLE_SHELTER_TYPES: ShelterType[] = ["car", "truck", "van"];

/**
 * Shelter types that require dimensions (L/W/H)
 */
export const DIMENSIONED_SHELTER_TYPES: ShelterType[] = ["shiftpod", "tent", "hexayurt", "car", "truck", "van"];

/**
 * Check if shelter type is a vehicle
 */
export function isVehicleType(type: ShelterType): boolean {
  return VEHICLE_SHELTER_TYPES.includes(type);
}

/**
 * Check if shelter type requires dimensions
 */
export function isDimensionedType(type: ShelterType): boolean {
  return DIMENSIONED_SHELTER_TYPES.includes(type);
}

// =============================================================================
// RV SPECIFICATIONS
// =============================================================================

// RvAmperage type and assertValidRvAmperage are imported from ./dues

/**
 * RV length constraints (in feet)
 */
export const RV_LENGTH_CONSTRAINTS = {
  min: 10,
  max: 50,
} as const;

/**
 * Generic shelter dimension constraints (in feet)
 */
export const SHELTER_DIMENSION_CONSTRAINTS = {
  min: 1,
  max: 100,
} as const;

/**
 * Assert valid RV length
 */
export function assertValidRvLength(length: number): void {
  requires(
    length >= RV_LENGTH_CONSTRAINTS.min && length <= RV_LENGTH_CONSTRAINTS.max,
    `RV length must be between ${RV_LENGTH_CONSTRAINTS.min} and ${RV_LENGTH_CONSTRAINTS.max} feet`,
  );
}

/**
 * Assert RV-specific fields are provided for RV shelters
 */
export function assertRvFieldsIfRequired(
  shelterType: ShelterType,
  rvLengthFt: number | null,
  rvAmperage: number | null,
): void {
  if (isRvType(shelterType)) {
    requires(rvAmperage !== null, "RV amperage is required for RV/trailer shelters");
    assertValidRvAmperage(rvAmperage);

    if (rvLengthFt !== null) {
      assertValidRvLength(rvLengthFt);
    }
  }
}

/**
 * Assert RV fields are NOT set for non-RV shelters
 */
export function assertNoRvFieldsIfNotRv(
  shelterType: ShelterType,
  rvLengthFt: number | null,
  rvAmperage: number | null,
): void {
  if (!isRvType(shelterType)) {
    requires(rvLengthFt === null, "RV length should not be set for non-RV shelters");
    requires(rvAmperage === null, "RV amperage should not be set for non-RV shelters");
  }
}

/**
 * Assert dimensions are valid and present for dimensioned shelter types
 */
export function assertDimensionsIfRequired(
  shelterType: ShelterType,
  lengthFt: number | null | undefined,
  widthFt: number | null | undefined,
  heightFt: number | null | undefined,
): void {
  if (!isDimensionedType(shelterType)) return;

  const { min, max } = SHELTER_DIMENSION_CONSTRAINTS;

  requires(lengthFt !== null && lengthFt !== undefined, "Length is required for this shelter type");
  requires(lengthFt >= min && lengthFt <= max, `Length must be between ${min} and ${max} feet`);

  requires(widthFt !== null && widthFt !== undefined, "Width is required for this shelter type");
  requires(widthFt >= min && widthFt <= max, `Width must be between ${min} and ${max} feet`);

  requires(heightFt !== null && heightFt !== undefined, "Height is required for this shelter type");
  requires(heightFt >= min && heightFt <= max, `Height must be between ${min} and ${max} feet`);
}

// =============================================================================
// SHELTER ASSIGNMENT STATUS STATE MACHINE
// =============================================================================

/**
 * Shelter assignment statuses
 * - pending: Request to join, awaiting owner/admin approval
 * - confirmed: Approved and confirmed member of shelter
 * - invited: Owner/admin sent an invitation to join shelter
 * - declined: Invitee declined the shelter invitation
 */
export const SHELTER_ASSIGNMENT_STATUSES = ["pending", "confirmed", "invited", "declined"] as const;
export type ShelterAssignmentStatus = (typeof SHELTER_ASSIGNMENT_STATUSES)[number];

/**
 * Valid status transitions
 *
 * pending -> confirmed (admin/owner approves join request)
 * invited -> confirmed (invitee accepts invitation)
 * invited -> declined (invitee declines invitation)
 * declined -> invited (re-invite after declining)
 * confirmed -> (no transitions, can only be removed)
 */
export const SHELTER_ASSIGNMENT_TRANSITIONS: Record<ShelterAssignmentStatus, ShelterAssignmentStatus[]> = {
  pending: ["confirmed"],
  invited: ["confirmed", "declined"],
  declined: ["invited"], // Can be re-invited
  confirmed: [], // Terminal state - removal is via deletion
};

/**
 * Check if status transition is valid
 */
export function isValidAssignmentTransition(from: ShelterAssignmentStatus, to: ShelterAssignmentStatus): boolean {
  if (from === to) return true;
  return SHELTER_ASSIGNMENT_TRANSITIONS[from].includes(to);
}

/**
 * Assert status transition is valid
 */
export function assertValidAssignmentTransition(
  from: ShelterAssignmentStatus | null,
  to: ShelterAssignmentStatus,
): void {
  // New assignments can be created in any valid status
  if (from === null) {
    if (!SHELTER_ASSIGNMENT_STATUSES.includes(to)) {
      throw new ContractError(`Invalid assignment status: ${to}`, "precondition");
    }
    return;
  }

  if (from === to) return;

  if (!isValidAssignmentTransition(from, to)) {
    throw new ContractError(`Invalid assignment status transition from '${from}' to '${to}'`, "precondition");
  }
}

/**
 * Assert valid assignment status
 */
export function assertValidAssignmentStatus(status: string): asserts status is ShelterAssignmentStatus {
  if (!SHELTER_ASSIGNMENT_STATUSES.includes(status as ShelterAssignmentStatus)) {
    throw new ContractError(
      `Invalid assignment status: ${status}. Must be one of: ${SHELTER_ASSIGNMENT_STATUSES.join(", ")}`,
      "precondition",
    );
  }
}

/**
 * Check if assignment is pending approval
 */
export function isPendingApproval(status: ShelterAssignmentStatus): boolean {
  return status === "pending";
}

/**
 * Check if assignment is confirmed
 */
export function isConfirmed(status: ShelterAssignmentStatus): boolean {
  return status === "confirmed";
}

/**
 * Check if assignment is an invitation awaiting response
 */
export function isInvited(status: ShelterAssignmentStatus): boolean {
  return status === "invited";
}

/**
 * Check if assignment invitation was declined
 */
export function isDeclined(status: ShelterAssignmentStatus): boolean {
  return status === "declined";
}

/**
 * Check if assignment is awaiting a response (pending approval or invitation response)
 */
export function isAwaitingResponse(status: ShelterAssignmentStatus): boolean {
  return status === "pending" || status === "invited";
}

// =============================================================================
// SHELTER CAPACITY RULES
// =============================================================================

/**
 * Default and maximum occupancy constraints
 */
export const OCCUPANCY_CONSTRAINTS = {
  minOccupants: 1,
  maxOccupants: 20, // Reasonable upper limit
  defaultOccupants: 1,
} as const;

/**
 * Assert valid max occupants value
 */
export function assertValidMaxOccupants(maxOccupants: number): void {
  requires(
    Number.isInteger(maxOccupants) && maxOccupants >= OCCUPANCY_CONSTRAINTS.minOccupants,
    `Max occupants must be at least ${OCCUPANCY_CONSTRAINTS.minOccupants}`,
  );
  requires(
    maxOccupants <= OCCUPANCY_CONSTRAINTS.maxOccupants,
    `Max occupants cannot exceed ${OCCUPANCY_CONSTRAINTS.maxOccupants}`,
  );
}

/**
 * Check if shelter has available capacity
 */
export function hasAvailableCapacity(currentOccupants: number, maxOccupants: number): boolean {
  return currentOccupants < maxOccupants;
}

/**
 * Assert shelter has capacity for new member
 */
export function assertHasCapacity(currentOccupants: number, maxOccupants: number): void {
  if (!hasAvailableCapacity(currentOccupants, maxOccupants)) {
    throw new ContractError(`Shelter is at capacity (${currentOccupants}/${maxOccupants})`, "precondition");
  }
}

/**
 * Assert reducing capacity won't displace existing members
 */
export function assertCapacityReductionValid(newMaxOccupants: number, currentOccupants: number): void {
  requires(
    newMaxOccupants >= currentOccupants,
    `Cannot reduce capacity to ${newMaxOccupants} when ${currentOccupants} members are assigned`,
  );
}

// =============================================================================
// OWNERSHIP RULES
// =============================================================================

/**
 * Shelter ownership data for validation
 */
export interface ShelterOwnershipContext {
  shelterId: string;
  ownerId: string;
  year: number;
}

/**
 * Assert user can create a shelter (doesn't already own one this year)
 */
export function assertCanCreateShelter(existingShelter: ShelterOwnershipContext | null): void {
  if (existingShelter !== null) {
    throw new ContractError(`You already have a shelter registered for ${existingShelter.year}`, "precondition");
  }
}

/**
 * Assert user is the shelter owner
 */
export function assertIsOwner(shelterOwnerId: string, userId: string): void {
  if (shelterOwnerId !== userId) {
    throw new ContractError("Only the shelter owner can perform this action", "precondition");
  }
}

/**
 * Assert user is NOT the shelter owner (for leave operations)
 */
export function assertIsNotOwner(isOwner: boolean): void {
  if (isOwner) {
    throw new ContractError("Shelter owners cannot leave their own shelter", "precondition");
  }
}

/**
 * Owner assignment rules
 * - Owner is always created with confirmed status
 * - Owner assignment uses is_owner: true
 */
export function getOwnerAssignmentDefaults(): { is_owner: true; status: "confirmed" } {
  return { is_owner: true, status: "confirmed" };
}

/**
 * Joiner assignment rules
 * - Joiner starts with pending status
 * - Joiner assignment uses is_owner: false
 */
export function getJoinerAssignmentDefaults(): { is_owner: false; status: "pending" } {
  return { is_owner: false, status: "pending" };
}

// =============================================================================
// SHELTER VALIDATION
// =============================================================================

/**
 * Shelter name constraints
 */
export const SHELTER_NAME_CONSTRAINTS = {
  maxLength: 100,
} as const;

/**
 * Assert valid shelter name (optional field)
 */
export function assertValidShelterName(name: string | null): void {
  if (name === null || name === "") return;
  requires(name.length <= SHELTER_NAME_CONSTRAINTS.maxLength, "Shelter name is too long (max 100 characters)");
}

/**
 * Shelter data for validation
 */
export interface ShelterData {
  shelter_type: ShelterType;
  name?: string | null;
  max_occupants: number;
  rv_length_ft?: number | null;
  rv_amperage?: number | null;
  shelter_description?: string | null;
  shelter_length_ft?: number | null;
  shelter_width_ft?: number | null;
  shelter_height_ft?: number | null;
  needs_power?: boolean | null;
  needs_pumping?: boolean | null;
}

/**
 * Assert shelter description is provided for "other" type
 */
export function assertShelterDescriptionIfOther(
  shelterType: ShelterType,
  description: string | null | undefined,
): void {
  if (shelterType === "other") {
    requires(
      description !== null && description !== undefined && description.trim().length > 0,
      'Shelter description is required when type is "other"',
    );
  }
}

/**
 * Shelter update data — all fields optional since partial updates are allowed.
 * shelter_type comes from the existing record, not the payload.
 */
export interface ShelterUpdateData {
  name?: string | null;
  max_occupants?: number;
  rv_length_ft?: number | null;
  rv_amperage?: number | null;
  shelter_description?: string | null;
  shelter_length_ft?: number | null;
  shelter_width_ft?: number | null;
  shelter_height_ft?: number | null;
  needs_power?: boolean;
  needs_pumping?: boolean;
}

interface ShelterUpdateValidationContext
  extends Pick<ShelterData, "shelter_length_ft" | "shelter_width_ft" | "shelter_height_ft" | "shelter_description"> {}

const DIMENSION_UPDATE_KEYS = ["shelter_length_ft", "shelter_width_ft", "shelter_height_ft"] as const;

/**
 * Normalize patch-style shelter updates before validating them.
 *
 * Edit UIs often send the entire form state, including unchanged null fields from
 * legacy shelters. Strip those no-op values so unrelated edits do not fail, and
 * when a single dimension changes, merge in the other current dimensions so the
 * contract can validate the complete dimension set.
 */
export function normalizeShelterUpdateForValidation(
  shelterType: ShelterType,
  currentData: ShelterUpdateValidationContext,
  data: ShelterUpdateData,
): ShelterUpdateData {
  const validationData: ShelterUpdateData = { ...data };

  if (isDimensionedType(shelterType)) {
    const hasDimensionChange = DIMENSION_UPDATE_KEYS.some(
      (key) => data[key] !== undefined && data[key] !== currentData[key],
    );

    if (hasDimensionChange) {
      for (const key of DIMENSION_UPDATE_KEYS) {
        validationData[key] = data[key] !== undefined ? data[key] : (currentData[key] ?? null);
      }
    } else {
      for (const key of DIMENSION_UPDATE_KEYS) {
        delete validationData[key];
      }
    }
  }

  if (shelterType === "other" && data.shelter_description !== undefined) {
    const currentDescription = currentData.shelter_description ?? null;

    if (data.shelter_description === currentDescription) {
      delete validationData.shelter_description;
    }
  }

  return validationData;
}

/**
 * Validate shelter update data against the shelter's existing type.
 * Only validates fields that are present in the update payload.
 */
export function assertValidShelterUpdate(shelterType: ShelterType, data: ShelterUpdateData): void {
  if (data.name !== undefined) {
    assertValidShelterName(data.name ?? null);
  }

  if (data.max_occupants !== undefined) {
    assertValidMaxOccupants(data.max_occupants);
  }

  // RV field validation
  if (isRvType(shelterType)) {
    if (data.rv_amperage !== undefined && data.rv_amperage !== null) {
      assertValidRvAmperage(data.rv_amperage);
    }
    if (data.rv_length_ft !== undefined && data.rv_length_ft !== null) {
      assertValidRvLength(data.rv_length_ft);
    }
  }

  // Dimension validation for dimensioned types
  if (isDimensionedType(shelterType)) {
    const hasAnyDimension =
      data.shelter_length_ft !== undefined ||
      data.shelter_width_ft !== undefined ||
      data.shelter_height_ft !== undefined;

    if (hasAnyDimension) {
      assertDimensionsIfRequired(
        shelterType,
        data.shelter_length_ft ?? null,
        data.shelter_width_ft ?? null,
        data.shelter_height_ft ?? null,
      );
    }
  }

  // "other" type description validation
  if (shelterType === "other" && data.shelter_description !== undefined) {
    assertShelterDescriptionIfOther(shelterType, data.shelter_description ?? null);
  }
}

/**
 * Validate complete shelter data
 */
export function assertValidShelterData(data: ShelterData): void {
  assertValidShelterType(data.shelter_type);
  assertValidShelterName(data.name ?? null);
  assertValidMaxOccupants(data.max_occupants);
  assertRvFieldsIfRequired(data.shelter_type, data.rv_length_ft ?? null, data.rv_amperage ?? null);
  assertShelterDescriptionIfOther(data.shelter_type, data.shelter_description ?? null);
  assertDimensionsIfRequired(
    data.shelter_type,
    data.shelter_length_ft ?? null,
    data.shelter_width_ft ?? null,
    data.shelter_height_ft ?? null,
  );
}

// =============================================================================
// JOIN REQUEST RULES
// =============================================================================

/**
 * Join request context
 */
export interface JoinRequestContext {
  shelterId: string;
  userId: string;
  currentOccupants: number;
  maxOccupants: number;
  existingAssignment: { id: string; status: ShelterAssignmentStatus } | null;
}

/**
 * Assert user can join shelter
 */
export function assertCanJoinShelter(context: JoinRequestContext): void {
  requireUUID(context.shelterId, "shelterId");
  requireUUID(context.userId, "userId");

  // Check capacity
  assertHasCapacity(context.currentOccupants, context.maxOccupants);

  // Check not already assigned
  if (context.existingAssignment !== null) {
    if (context.existingAssignment.status === "pending") {
      throw new ContractError("You already have a pending join request for this shelter", "precondition");
    }
    throw new ContractError("You are already assigned to this shelter", "precondition");
  }
}

/**
 * Assert join request can be approved
 */
export function assertCanApproveJoinRequest(
  assignment: { status: ShelterAssignmentStatus; is_owner: boolean } | null,
): void {
  if (assignment === null) {
    throw new ContractError("Assignment not found", "precondition");
  }

  if (assignment.is_owner) {
    throw new ContractError("Cannot approve owner assignment", "precondition");
  }

  if (assignment.status === "confirmed") {
    throw new ContractError("Assignment is already confirmed", "precondition");
  }
}

/**
 * Assert user can leave shelter
 */
export function assertCanLeaveShelter(assignment: { is_owner: boolean; user_id: string } | null, userId: string): void {
  if (assignment === null) {
    throw new ContractError("Assignment not found", "precondition");
  }

  if (assignment.user_id !== userId) {
    throw new ContractError("Can only leave your own assignment", "precondition");
  }

  assertIsNotOwner(assignment.is_owner);
}

// =============================================================================
// POD RULES
// =============================================================================

/**
 * Pod name constraints
 */
export const POD_NAME_CONSTRAINTS = {
  minLength: 1,
  maxLength: 100,
} as const;

/**
 * Pod description constraints
 */
export const POD_DESCRIPTION_CONSTRAINTS = {
  maxLength: 500,
} as const;

/**
 * Assert valid pod name
 */
export function assertValidPodName(name: string): void {
  requires(name.trim().length >= POD_NAME_CONSTRAINTS.minLength, "Pod name cannot be empty");
  requires(name.length <= POD_NAME_CONSTRAINTS.maxLength, "Pod name is too long (max 100 characters)");
}

/**
 * Assert valid pod description
 */
export function assertValidPodDescription(description: string | null): void {
  if (description === null || description === "") return;
  requires(description.length <= POD_DESCRIPTION_CONSTRAINTS.maxLength, "Pod description is too long (max 500 chars)");
}

/**
 * Pod data for validation
 */
export interface PodData {
  name: string;
  description?: string | null;
  year: number;
}

/**
 * Validate complete pod data
 */
export function assertValidPodData(data: PodData): void {
  assertValidPodName(data.name);
  assertValidPodDescription(data.description ?? null);
  requires(data.year >= 2020 && data.year <= 2100, "Invalid year");
}

// =============================================================================
// SHELTER STATISTICS
// =============================================================================

/**
 * Shelter summary for statistics
 */
export interface ShelterSummary {
  id: string;
  shelter_type: ShelterType;
  max_occupants: number;
  current_occupants: number;
  rv_amperage?: number | null;
}

/**
 * Calculate shelter statistics
 */
export interface ShelterStatistics {
  total_shelters: number;
  total_capacity: number;
  total_occupants: number;
  available_spots: number;
  by_type: Record<ShelterType, number>;
  rv_30amp_count: number;
  rv_50amp_count: number;
  total_rv_amperage: number;
}

/**
 * Calculate shelter statistics from list
 */
export function calculateShelterStatistics(shelters: ShelterSummary[]): ShelterStatistics {
  const stats: ShelterStatistics = {
    total_shelters: shelters.length,
    total_capacity: 0,
    total_occupants: 0,
    available_spots: 0,
    by_type: { rv: 0, shiftpod: 0, tent: 0, hexayurt: 0, other: 0, car: 0, truck: 0, van: 0, trailer: 0 },
    rv_30amp_count: 0,
    rv_50amp_count: 0,
    total_rv_amperage: 0,
  };

  for (const shelter of shelters) {
    stats.total_capacity += shelter.max_occupants;
    stats.total_occupants += shelter.current_occupants;
    stats.by_type[shelter.shelter_type]++;

    if (isRvType(shelter.shelter_type) && shelter.rv_amperage) {
      if (shelter.rv_amperage === 30) {
        stats.rv_30amp_count++;
      } else if (shelter.rv_amperage === 50) {
        stats.rv_50amp_count++;
      }
      stats.total_rv_amperage += shelter.rv_amperage;
    }
  }

  stats.available_spots = stats.total_capacity - stats.total_occupants;

  return stats;
}

// =============================================================================
// PLACEMENT RULES (MAP COORDINATES)
// =============================================================================

/**
 * Map coordinate constraints
 */
export const MAP_CONSTRAINTS = {
  minX: 0,
  maxX: 1000,
  minY: 0,
  maxY: 1000,
} as const;

/**
 * Assert valid map coordinates
 */
export function assertValidMapCoordinates(x: number, y: number): void {
  requires(x >= MAP_CONSTRAINTS.minX && x <= MAP_CONSTRAINTS.maxX, `Map X coordinate must be between 0 and 1000`);
  requires(y >= MAP_CONSTRAINTS.minY && y <= MAP_CONSTRAINTS.maxY, `Map Y coordinate must be between 0 and 1000`);
}

/**
 * Check if shelter is placed on map
 */
export function isPlacedOnMap(mapX: number | null, mapY: number | null): boolean {
  return mapX !== null && mapY !== null;
}

/**
 * Get placement status
 */
export function getPlacementStatus(mapX: number | null, mapY: number | null): "placed" | "unplaced" {
  return isPlacedOnMap(mapX, mapY) ? "placed" : "unplaced";
}
