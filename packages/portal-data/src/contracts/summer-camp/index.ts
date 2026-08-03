/**
 * Design by Contract: Summer Camp (Work Weekend)
 *
 * Defines state machines and business rules for:
 * - Summer camp RSVPs
 * - Task signups and completion
 * - Lodging and cost tracking
 * - Container inventory processing workflow
 */

import { ContractError, requires } from "../index";
import type { InventoryCondition } from "../inventory";

// =============================================================================
// RSVP STATE MACHINE
// =============================================================================

export const RSVP_STATUSES = ["pending", "confirmed", "cancelled"] as const;
export type RsvpStatus = (typeof RSVP_STATUSES)[number];

export const RSVP_TERMINAL_STATUSES: RsvpStatus[] = ["cancelled"];

/**
 * Valid RSVP status transitions
 */
export const RSVP_STATUS_TRANSITIONS: Record<RsvpStatus, RsvpStatus[]> = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["cancelled"], // Can cancel after confirming
  cancelled: ["pending"], // Can re-RSVP after cancelling
};

/**
 * Check if RSVP status transition is valid
 */
export function isValidRsvpTransition(from: RsvpStatus, to: RsvpStatus): boolean {
  if (from === to) return true;
  return RSVP_STATUS_TRANSITIONS[from].includes(to);
}

/**
 * Assert RSVP status transition is valid
 */
export function assertValidRsvpTransition(from: RsvpStatus | null, to: RsvpStatus): void {
  if (from === null) return;
  if (from === to) return;

  if (!isValidRsvpTransition(from, to)) {
    throw new ContractError(`Invalid RSVP transition from '${from}' to '${to}'`, "precondition");
  }
}

/**
 * Assert valid RSVP status
 */
export function assertValidRsvpStatus(status: string): asserts status is RsvpStatus {
  if (!RSVP_STATUSES.includes(status as RsvpStatus)) {
    throw new ContractError(
      `Invalid RSVP status: ${status}. Must be one of: ${RSVP_STATUSES.join(", ")}`,
      "precondition",
    );
  }
}

// =============================================================================
// LODGING TYPES
// =============================================================================

export const LODGING_TYPES = ["airbnb", "camping", "day_trip"] as const;
export type LodgingType = (typeof LODGING_TYPES)[number];

/**
 * Assert valid lodging type
 */
export function assertValidLodgingType(type: string): asserts type is LodgingType {
  if (!LODGING_TYPES.includes(type as LodgingType)) {
    throw new ContractError(
      `Invalid lodging type: ${type}. Must be one of: ${LODGING_TYPES.join(", ")}`,
      "precondition",
    );
  }
}

/**
 * Check if lodging type requires bed assignment
 */
export function lodgingRequiresBed(type: LodgingType): boolean {
  return type === "airbnb";
}

/**
 * Check if lodging type incurs airbnb cost
 */
export function lodgingHasAirbnbCost(type: LodgingType): boolean {
  return type === "airbnb";
}

/**
 * Assert bed assignment is consistent with lodging type
 */
export function assertBedConsistency(lodgingType: LodgingType, needsBed: boolean): void {
  if (lodgingType !== "airbnb" && needsBed) {
    throw new ContractError("Only airbnb lodging can request a bed", "precondition");
  }
}

// =============================================================================
// TASK SIGNUP STATE MACHINE
// =============================================================================

export const TASK_SIGNUP_STATUSES = ["signed_up", "completed", "no_show"] as const;
export type TaskSignupStatus = (typeof TASK_SIGNUP_STATUSES)[number];

export const TASK_SIGNUP_TERMINAL_STATUSES: TaskSignupStatus[] = ["completed", "no_show"];

/**
 * Valid task signup transitions
 */
export const TASK_SIGNUP_TRANSITIONS: Record<TaskSignupStatus, TaskSignupStatus[]> = {
  signed_up: ["completed", "no_show"],
  completed: [], // Terminal
  no_show: ["signed_up"], // Can re-signup if no-showed (forgiveness)
};

/**
 * Check if task signup transition is valid
 */
export function isValidTaskSignupTransition(from: TaskSignupStatus, to: TaskSignupStatus): boolean {
  if (from === to) return true;
  return TASK_SIGNUP_TRANSITIONS[from].includes(to);
}

/**
 * Assert task signup transition is valid
 */
export function assertValidTaskSignupTransition(from: TaskSignupStatus | null, to: TaskSignupStatus): void {
  if (from === null) return;
  if (from === to) return;

  if (!isValidTaskSignupTransition(from, to)) {
    throw new ContractError(`Invalid task signup transition from '${from}' to '${to}'`, "precondition");
  }
}

/**
 * Assert valid task signup status
 */
export function assertValidTaskSignupStatus(status: string): asserts status is TaskSignupStatus {
  if (!TASK_SIGNUP_STATUSES.includes(status as TaskSignupStatus)) {
    throw new ContractError(
      `Invalid task signup status: ${status}. Must be one of: ${TASK_SIGNUP_STATUSES.join(", ")}`,
      "precondition",
    );
  }
}

// =============================================================================
// SUMMER CAMP TASK CATEGORIES
// =============================================================================

/**
 * Summer camp specific task categories
 * These are distinct from build/strike tasks
 */
export const SUMMER_CAMP_TASK_CATEGORIES = [
  "inventory_count", // Counting items in containers
  "inventory_sort", // Sorting and organizing items
  "inventory_repair", // Fixing broken items
  "container_unpack", // Unpacking containers
  "container_repack", // Repacking containers
  "welding", // Welding projects
  "building", // Construction projects
  "cleaning", // Cleaning items/containers
  "planning", // Planning and coordination
  "other",
] as const;
export type SummerCampTaskCategory = (typeof SUMMER_CAMP_TASK_CATEGORIES)[number];

/**
 * Assert valid summer camp task category
 */
export function assertValidSummerCampTaskCategory(category: string): asserts category is SummerCampTaskCategory {
  if (!SUMMER_CAMP_TASK_CATEGORIES.includes(category as SummerCampTaskCategory)) {
    throw new ContractError(
      `Invalid summer camp task category: ${category}. Must be one of: ${SUMMER_CAMP_TASK_CATEGORIES.join(", ")}`,
      "precondition",
    );
  }
}

/**
 * Check if category is inventory-related
 */
export function isInventoryTask(category: SummerCampTaskCategory): boolean {
  return ["inventory_count", "inventory_sort", "inventory_repair", "container_unpack", "container_repack"].includes(
    category,
  );
}

// =============================================================================
// REQUIRED SKILLS
// =============================================================================

export const REQUIRED_SKILLS = [
  "welding",
  "power_tools",
  "electrical",
  "plumbing",
  "carpentry",
  "heavy_lifting",
  "organization",
  "inventory_management",
  "forklift",
  "driving",
] as const;
export type RequiredSkill = (typeof REQUIRED_SKILLS)[number];

/**
 * Assert valid required skill
 */
export function assertValidRequiredSkill(skill: string): asserts skill is RequiredSkill {
  if (!REQUIRED_SKILLS.includes(skill as RequiredSkill)) {
    throw new ContractError(
      `Invalid required skill: ${skill}. Must be one of: ${REQUIRED_SKILLS.join(", ")}`,
      "precondition",
    );
  }
}

/**
 * Assert all skills in array are valid
 */
export function assertValidRequiredSkills(skills: string[]): asserts skills is RequiredSkill[] {
  for (const skill of skills) {
    assertValidRequiredSkill(skill);
  }
}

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

// =============================================================================
// COST CALCULATION
// =============================================================================

export interface SummerCampCosts {
  airbnb_cost_per_person: number;
  food_cost_per_person: number;
}

export interface RsvpCostCalculation {
  lodging_type: LodgingType;
  owes_airbnb: boolean;
  owes_food: boolean;
  amount_paid: number;
}

/**
 * Calculate total amount owed for RSVP
 */
export function calculateAmountOwed(rsvp: RsvpCostCalculation, costs: SummerCampCosts): number {
  let total = 0;
  if (rsvp.owes_airbnb && rsvp.lodging_type === "airbnb") {
    total += costs.airbnb_cost_per_person;
  }
  if (rsvp.owes_food) {
    total += costs.food_cost_per_person;
  }
  return total;
}

/**
 * Calculate remaining balance
 */
export function calculateBalance(rsvp: RsvpCostCalculation, costs: SummerCampCosts): number {
  const owed = calculateAmountOwed(rsvp, costs);
  return owed - rsvp.amount_paid;
}

/**
 * Check if RSVP is paid in full
 */
export function isPaidInFull(rsvp: RsvpCostCalculation, costs: SummerCampCosts): boolean {
  return calculateBalance(rsvp, costs) <= 0;
}

/**
 * Assert cost per person is valid
 */
export function assertValidCostPerPerson(cost: number, field: string): void {
  requires(cost >= 0, `${field} cannot be negative`);
  requires(cost <= 1000, `${field} seems unreasonably high (max $1000)`);
}

// =============================================================================
// ATTENDANCE TRACKING
// =============================================================================

export interface SummerCampAttendanceSummary {
  total_rsvps: number;
  confirmed: number;
  pending: number;
  cancelled: number;
  airbnb_count: number;
  camping_count: number;
  day_trip_count: number;
}

/**
 * Check if event has capacity for more RSVPs
 */
export function hasCapacity(currentConfirmed: number, maxAttendees: number | null): boolean {
  if (maxAttendees === null) return true;
  return currentConfirmed < maxAttendees;
}

/**
 * Assert event has capacity
 */
export function assertEventHasCapacity(currentConfirmed: number, maxAttendees: number | null): void {
  if (!hasCapacity(currentConfirmed, maxAttendees)) {
    throw new ContractError(`Event is at capacity (${maxAttendees} attendees)`, "precondition");
  }
}

// =============================================================================
// TASK SIGNUP VALIDATION
// =============================================================================

/**
 * Check if user can sign up for task
 */
export function canSignUpForTask(
  currentSignups: number,
  maxSignups: number | null,
  userAlreadySignedUp: boolean,
): { allowed: boolean; reason?: string } {
  if (userAlreadySignedUp) {
    return { allowed: false, reason: "Already signed up for this task" };
  }
  if (maxSignups !== null && currentSignups >= maxSignups) {
    return { allowed: false, reason: `Task is full (${maxSignups} max signups)` };
  }
  return { allowed: true };
}

/**
 * Assert user can sign up for task
 */
export function assertCanSignUpForTask(
  currentSignups: number,
  maxSignups: number | null,
  userAlreadySignedUp: boolean,
): void {
  const check = canSignUpForTask(currentSignups, maxSignups, userAlreadySignedUp);
  if (!check.allowed) {
    throw new ContractError(check.reason ?? "Cannot sign up for task", "precondition");
  }
}

/**
 * Check if user has required skills for task
 */
export function hasRequiredSkills(userSkills: RequiredSkill[], taskRequiredSkills: RequiredSkill[]): boolean {
  if (taskRequiredSkills.length === 0) return true;
  return taskRequiredSkills.every((required) => userSkills.includes(required));
}

/**
 * Get missing skills for task
 */
export function getMissingSkills(userSkills: RequiredSkill[], taskRequiredSkills: RequiredSkill[]): RequiredSkill[] {
  return taskRequiredSkills.filter((required) => !userSkills.includes(required));
}

// =============================================================================
// EVENT VALIDATION
// =============================================================================

/**
 * Assert event dates are valid
 */
export function assertValidEventDates(startDate: string, endDate: string): void {
  const start = new Date(startDate);
  const end = new Date(endDate);

  requires(!Number.isNaN(start.getTime()), "Invalid start date");
  requires(!Number.isNaN(end.getTime()), "Invalid end date");
  requires(start <= end, "Start date must be before or equal to end date");
}

/**
 * Assert max attendees is valid
 */
export function assertValidMaxAttendees(max: number | null): void {
  if (max === null) return;
  requires(Number.isInteger(max), "Max attendees must be an integer");
  requires(max > 0, "Max attendees must be positive");
  requires(max <= 100, "Max attendees seems unreasonably high (max 100)");
}

/**
 * Assert estimated hours is valid for summer camp task
 */
export function assertValidSummerCampEstimatedHours(hours: number | null): void {
  if (hours === null) return;
  requires(hours > 0, "Estimated hours must be positive");
  requires(hours <= 24, "Estimated hours cannot exceed 24 for a single task");
}

// =============================================================================
// DIETARY RESTRICTIONS & ALLERGIES
// =============================================================================

/**
 * Common dietary restrictions
 */
export const DIETARY_RESTRICTIONS = [
  "vegetarian",
  "vegan",
  "pescatarian",
  "gluten_free",
  "dairy_free",
  "nut_free",
  "kosher",
  "halal",
  "low_sodium",
  "diabetic",
  "other",
] as const;
export type DietaryRestriction = (typeof DIETARY_RESTRICTIONS)[number];

/**
 * Common food allergies (medical severity)
 */
export const FOOD_ALLERGIES = [
  "peanuts",
  "tree_nuts",
  "dairy",
  "eggs",
  "wheat",
  "soy",
  "fish",
  "shellfish",
  "sesame",
  "other",
] as const;
export type FoodAllergy = (typeof FOOD_ALLERGIES)[number];

/**
 * Assert valid dietary restriction
 */
export function assertValidDietaryRestriction(restriction: string): asserts restriction is DietaryRestriction {
  if (!DIETARY_RESTRICTIONS.includes(restriction as DietaryRestriction)) {
    throw new ContractError(
      `Invalid dietary restriction: ${restriction}. Must be one of: ${DIETARY_RESTRICTIONS.join(", ")}`,
      "precondition",
    );
  }
}

/**
 * Assert valid food allergy
 */
export function assertValidFoodAllergy(allergy: string): asserts allergy is FoodAllergy {
  if (!FOOD_ALLERGIES.includes(allergy as FoodAllergy)) {
    throw new ContractError(
      `Invalid food allergy: ${allergy}. Must be one of: ${FOOD_ALLERGIES.join(", ")}`,
      "precondition",
    );
  }
}

/**
 * Attendee dietary profile
 */
export interface AttendeeDietaryProfile {
  user_id: string;
  dietary_restrictions: DietaryRestriction[];
  food_allergies: FoodAllergy[];
  allergy_severity: "mild" | "moderate" | "severe" | null;
  dietary_notes: string | null;
}

/** @deprecated Misspelling kept for compatibility — use {@link AttendeeDietaryProfile}. */
export type AttendeDietaryProfile = AttendeeDietaryProfile;

/**
 * Check if attendee has any allergies
 */
export function hasAllergies(profile: AttendeeDietaryProfile): boolean {
  return profile.food_allergies.length > 0;
}

/**
 * Check if attendee has severe allergies (requires special handling)
 */
export function hasSevereAllergies(profile: AttendeeDietaryProfile): boolean {
  return profile.allergy_severity === "severe" && profile.food_allergies.length > 0;
}

/**
 * Get all unique dietary restrictions for a group
 */
export function aggregateDietaryRestrictions(profiles: AttendeeDietaryProfile[]): DietaryRestriction[] {
  const restrictions = new Set<DietaryRestriction>();
  for (const profile of profiles) {
    for (const restriction of profile.dietary_restrictions) {
      restrictions.add(restriction);
    }
  }
  return Array.from(restrictions);
}

/**
 * Get all unique allergies for a group (for kitchen awareness)
 */
export function aggregateAllergies(profiles: AttendeeDietaryProfile[]): FoodAllergy[] {
  const allergies = new Set<FoodAllergy>();
  for (const profile of profiles) {
    for (const allergy of profile.food_allergies) {
      allergies.add(allergy);
    }
  }
  return Array.from(allergies);
}

// =============================================================================
// ARRIVAL & DEPARTURE TRACKING
// =============================================================================

export interface AttendeeArrivalDeparture {
  user_id: string;
  arrival_date: string;
  arrival_time: string | null; // HH:MM format
  departure_date: string;
  departure_time: string | null;
  needs_ride_from_airport: boolean;
  needs_ride_to_airport: boolean;
  flight_info: string | null;
}

/**
 * Assert arrival/departure dates are within event dates
 */
export function assertArrivalDepartureWithinEvent(
  arrival: string,
  departure: string,
  eventStart: string,
  eventEnd: string,
): void {
  const arrivalDate = new Date(arrival);
  const departureDate = new Date(departure);
  const start = new Date(eventStart);
  const end = new Date(eventEnd);

  // Allow arrival 1 day before event start (early arrival)
  const earlyArrival = new Date(start);
  earlyArrival.setDate(earlyArrival.getDate() - 1);

  // Allow departure 1 day after event end (late departure)
  const lateDeparture = new Date(end);
  lateDeparture.setDate(lateDeparture.getDate() + 1);

  requires(arrivalDate >= earlyArrival, "Arrival date is too early (max 1 day before event)");
  requires(departureDate <= lateDeparture, "Departure date is too late (max 1 day after event)");
  requires(arrivalDate <= departureDate, "Arrival must be before or on departure date");
}

/**
 * Assert valid time format (HH:MM)
 */
export function assertValidTimeFormat(time: string | null): void {
  if (time === null) return;
  const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;
  requires(timeRegex.test(time), `Invalid time format: ${time}. Must be HH:MM (24-hour)`);
}

/**
 * Calculate days attending for an attendee
 */
export function calculateDaysAttending(arrival: string, departure: string): number {
  const arrivalDate = new Date(arrival);
  const departureDate = new Date(departure);
  const diffTime = departureDate.getTime() - arrivalDate.getTime();
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  return diffDays + 1; // Include both arrival and departure days
}

/**
 * Get attendees present on a specific date
 */
export function getAttendeesOnDate(attendees: AttendeeArrivalDeparture[], date: string): AttendeeArrivalDeparture[] {
  const targetDate = new Date(date);
  return attendees.filter((a) => {
    const arrival = new Date(a.arrival_date);
    const departure = new Date(a.departure_date);
    return arrival <= targetDate && targetDate <= departure;
  });
}

// =============================================================================
// MEAL PLANNING
// =============================================================================

export const MEAL_TYPES = ["breakfast", "lunch", "dinner", "snacks"] as const;
export type MealType = (typeof MEAL_TYPES)[number];

/**
 * Assert valid meal type
 */
export function assertValidMealType(meal: string): asserts meal is MealType {
  if (!MEAL_TYPES.includes(meal as MealType)) {
    throw new ContractError(`Invalid meal type: ${meal}. Must be one of: ${MEAL_TYPES.join(", ")}`, "precondition");
  }
}

export interface MealPlan {
  date: string;
  meal_type: MealType;
  menu_description: string | null;
  expected_headcount: number;
  actual_headcount: number | null;
  cook_lead_id: string | null;
  prep_helpers_needed: number;
  prep_helpers_signed_up: number;
  notes: string | null;
}

export interface AttendeeeMealRsvp {
  user_id: string;
  date: string;
  meals: MealType[];
}

/**
 * Calculate expected headcount for a meal based on RSVPs
 */
export function calculateMealHeadcount(
  attendees: AttendeeArrivalDeparture[],
  mealRsvps: AttendeeeMealRsvp[],
  date: string,
  mealType: MealType,
): number {
  // Get attendees present on that date
  const presentAttendees = getAttendeesOnDate(attendees, date);
  const presentUserIds = new Set(presentAttendees.map((a) => a.user_id));

  // Count RSVPs for this specific meal
  let count = 0;
  for (const rsvp of mealRsvps) {
    if (rsvp.date === date && rsvp.meals.includes(mealType) && presentUserIds.has(rsvp.user_id)) {
      count++;
    }
  }

  // If no specific RSVPs, default to all present attendees
  if (count === 0 && mealRsvps.filter((r) => r.date === date).length === 0) {
    return presentAttendees.length;
  }

  return count;
}

/**
 * Check if meal has enough prep helpers
 */
export function mealHasEnoughHelpers(meal: MealPlan): boolean {
  return meal.prep_helpers_signed_up >= meal.prep_helpers_needed;
}

/**
 * Get meals missing cook leads
 */
export function getMealsWithoutCooks(meals: MealPlan[]): MealPlan[] {
  return meals.filter((m) => m.cook_lead_id === null);
}

/**
 * Get meals with dietary conflicts (no suitable options)
 */
export function getMealDietaryConflicts(
  _meal: MealPlan,
  attendeeProfiles: AttendeeDietaryProfile[],
  mealAccommodates: DietaryRestriction[],
): DietaryRestriction[] {
  const requiredRestrictions = aggregateDietaryRestrictions(attendeeProfiles);
  return requiredRestrictions.filter((r) => !mealAccommodates.includes(r));
}

// =============================================================================
// DAILY HEADCOUNT SUMMARY
// =============================================================================

export interface DailyHeadcount {
  date: string;
  total_attendees: number;
  breakfast_count: number;
  lunch_count: number;
  dinner_count: number;
  vegetarian_count: number;
  vegan_count: number;
  gluten_free_count: number;
  allergy_count: number;
  arrivals_today: number;
  departures_today: number;
}

/**
 * Calculate daily headcount summary
 */
export function calculateDailyHeadcount(
  date: string,
  attendees: AttendeeArrivalDeparture[],
  dietaryProfiles: AttendeeDietaryProfile[],
  mealRsvps: AttendeeeMealRsvp[],
): DailyHeadcount {
  const presentAttendees = getAttendeesOnDate(attendees, date);
  const presentUserIds = new Set(presentAttendees.map((a) => a.user_id));

  // Get dietary profiles for present attendees
  const presentProfiles = dietaryProfiles.filter((p) => presentUserIds.has(p.user_id));

  // Count arrivals and departures
  const arrivals = attendees.filter((a) => a.arrival_date === date).length;
  const departures = attendees.filter((a) => a.departure_date === date).length;

  // Default meal counts to all present if no specific RSVPs
  const dayRsvps = mealRsvps.filter((r) => r.date === date);
  const hasSpecificRsvps = dayRsvps.length > 0;

  return {
    date,
    total_attendees: presentAttendees.length,
    breakfast_count: hasSpecificRsvps
      ? calculateMealHeadcount(attendees, mealRsvps, date, "breakfast")
      : presentAttendees.length,
    lunch_count: hasSpecificRsvps
      ? calculateMealHeadcount(attendees, mealRsvps, date, "lunch")
      : presentAttendees.length,
    dinner_count: hasSpecificRsvps
      ? calculateMealHeadcount(attendees, mealRsvps, date, "dinner")
      : presentAttendees.length,
    vegetarian_count: presentProfiles.filter(
      (p) => p.dietary_restrictions.includes("vegetarian") || p.dietary_restrictions.includes("vegan"),
    ).length,
    vegan_count: presentProfiles.filter((p) => p.dietary_restrictions.includes("vegan")).length,
    gluten_free_count: presentProfiles.filter((p) => p.dietary_restrictions.includes("gluten_free")).length,
    allergy_count: presentProfiles.filter((p) => p.food_allergies.length > 0).length,
    arrivals_today: arrivals,
    departures_today: departures,
  };
}

// =============================================================================
// EVENT SHOPPING LIST
// =============================================================================

export const SHOPPING_CATEGORIES = [
  "produce",
  "meat_protein",
  "dairy",
  "dry_goods",
  "beverages",
  "snacks",
  "supplies",
  "other",
] as const;
export type ShoppingCategory = (typeof SHOPPING_CATEGORIES)[number];

/**
 * Assert valid shopping category
 */
export function assertValidShoppingCategory(category: string): asserts category is ShoppingCategory {
  if (!SHOPPING_CATEGORIES.includes(category as ShoppingCategory)) {
    throw new ContractError(
      `Invalid shopping category: ${category}. Must be one of: ${SHOPPING_CATEGORIES.join(", ")}`,
      "precondition",
    );
  }
}

export interface ShoppingListItem {
  id: string;
  event_id: string;
  name: string;
  category: ShoppingCategory;
  quantity_needed: number;
  unit: string;
  quantity_purchased: number;
  estimated_cost: number | null;
  actual_cost: number | null;
  assigned_to: string | null;
  purchased: boolean;
  purchase_location: string | null;
  notes: string | null;
  for_meal_date: string | null; // Links to specific meal
  for_meal_type: MealType | null;
}

/**
 * Check if shopping item is assigned
 */
export function isShoppingItemAssigned(item: ShoppingListItem): boolean {
  return item.assigned_to !== null;
}

/**
 * Check if shopping item is complete
 */
export function isShoppingItemComplete(item: ShoppingListItem): boolean {
  return item.purchased && item.quantity_purchased >= item.quantity_needed;
}

/**
 * Calculate shopping list completion percentage
 */
export function calculateShoppingProgress(items: ShoppingListItem[]): number {
  if (items.length === 0) return 100;
  const completed = items.filter((i) => isShoppingItemComplete(i)).length;
  return Math.round((completed / items.length) * 100);
}

/**
 * Calculate total estimated shopping cost
 */
export function calculateEstimatedShoppingCost(items: ShoppingListItem[]): number {
  return items.reduce((sum, item) => sum + (item.estimated_cost ?? 0), 0);
}

/**
 * Calculate total actual shopping cost
 */
export function calculateActualShoppingCost(items: ShoppingListItem[]): number {
  return items.reduce((sum, item) => sum + (item.actual_cost ?? 0), 0);
}

/**
 * Get items assigned to specific user
 */
export function getShoppingItemsForUser(items: ShoppingListItem[], userId: string): ShoppingListItem[] {
  return items.filter((i) => i.assigned_to === userId);
}

/**
 * Get unassigned shopping items
 */
export function getUnassignedShoppingItems(items: ShoppingListItem[]): ShoppingListItem[] {
  return items.filter((i) => !isShoppingItemAssigned(i));
}

/**
 * Get unpurchased shopping items
 */
export function getUnpurchasedShoppingItems(items: ShoppingListItem[]): ShoppingListItem[] {
  return items.filter((i) => !i.purchased);
}

/**
 * Group shopping items by category
 */
export function groupShoppingByCategory(items: ShoppingListItem[]): Record<ShoppingCategory, ShoppingListItem[]> {
  const grouped: Record<ShoppingCategory, ShoppingListItem[]> = {
    produce: [],
    meat_protein: [],
    dairy: [],
    dry_goods: [],
    beverages: [],
    snacks: [],
    supplies: [],
    other: [],
  };

  for (const item of items) {
    grouped[item.category].push(item);
  }

  return grouped;
}

/**
 * Group shopping items by assignee
 */
export function groupShoppingByAssignee(items: ShoppingListItem[]): Map<string | null, ShoppingListItem[]> {
  const grouped = new Map<string | null, ShoppingListItem[]>();

  for (const item of items) {
    const existing = grouped.get(item.assigned_to) ?? [];
    existing.push(item);
    grouped.set(item.assigned_to, existing);
  }

  return grouped;
}

/**
 * Assert shopping quantity is valid
 */
export function assertValidShoppingQuantity(quantity: number): void {
  requires(quantity > 0, "Shopping quantity must be positive");
  requires(quantity <= 1000, "Shopping quantity seems unreasonably high");
}

/**
 * Assert shopping cost is valid
 */
export function assertValidShoppingCost(cost: number | null): void {
  if (cost === null) return;
  requires(cost >= 0, "Shopping cost cannot be negative");
  requires(cost <= 10000, "Shopping cost seems unreasonably high (max $10,000)");
}

// =============================================================================
// ATTENDEE SUMMARY
// =============================================================================

export interface AttendeeSummary {
  user_id: string;
  name: string;
  rsvp_status: RsvpStatus;
  lodging_type: LodgingType;
  arrival_date: string | null;
  departure_date: string | null;
  dietary_restrictions: DietaryRestriction[];
  food_allergies: FoodAllergy[];
  tasks_signed_up: number;
  tasks_completed: number;
  shopping_items_assigned: number;
  shopping_items_purchased: number;
  amount_owed: number;
  amount_paid: number;
}

/**
 * Check if attendee profile is complete
 */
export function isAttendeeProfileComplete(attendee: AttendeeSummary): boolean {
  return attendee.rsvp_status === "confirmed" && attendee.arrival_date !== null && attendee.departure_date !== null;
}

/**
 * Get attendees with incomplete profiles
 */
export function getIncompleteProfiles(attendees: AttendeeSummary[]): AttendeeSummary[] {
  return attendees.filter((a) => a.rsvp_status === "confirmed" && !isAttendeeProfileComplete(a));
}

/**
 * Get attendees who haven't paid
 */
export function getUnpaidAttendees(attendees: AttendeeSummary[]): AttendeeSummary[] {
  return attendees.filter((a) => a.rsvp_status === "confirmed" && a.amount_owed > a.amount_paid);
}

/**
 * Calculate event totals
 */
export function calculateEventTotals(attendees: AttendeeSummary[]): {
  total_confirmed: number;
  total_pending: number;
  total_amount_owed: number;
  total_amount_paid: number;
  total_tasks_completed: number;
  total_shopping_purchased: number;
} {
  const confirmed = attendees.filter((a) => a.rsvp_status === "confirmed");
  const pending = attendees.filter((a) => a.rsvp_status === "pending");

  return {
    total_confirmed: confirmed.length,
    total_pending: pending.length,
    total_amount_owed: attendees.reduce((sum, a) => sum + a.amount_owed, 0),
    total_amount_paid: attendees.reduce((sum, a) => sum + a.amount_paid, 0),
    total_tasks_completed: attendees.reduce((sum, a) => sum + a.tasks_completed, 0),
    total_shopping_purchased: attendees.reduce((sum, a) => sum + a.shopping_items_purchased, 0),
  };
}
