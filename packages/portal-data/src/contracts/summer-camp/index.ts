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
import type { AttendeeDietaryProfile, DietaryRestriction, FoodAllergy } from "./dietary";
import { aggregateDietaryRestrictions } from "./dietary";
import type { LodgingType } from "./lodging";
import type { RsvpStatus } from "./rsvp";

export * from "./attendance";
export * from "./costs";
export * from "./dietary";
export * from "./event";
export * from "./inventory";
export * from "./lodging";
export * from "./rsvp";
export * from "./tasks";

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
