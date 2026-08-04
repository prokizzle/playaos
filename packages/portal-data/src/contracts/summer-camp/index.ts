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
import type { DietaryRestriction, FoodAllergy } from "./dietary";
import type { LodgingType } from "./lodging";
import type { MealType } from "./meals";
import type { RsvpStatus } from "./rsvp";

export * from "./arrival";
export * from "./attendance";
export * from "./costs";
export * from "./dietary";
export * from "./event";
export * from "./headcount";
export * from "./inventory";
export * from "./lodging";
export * from "./meals";
export * from "./rsvp";
export * from "./tasks";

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
