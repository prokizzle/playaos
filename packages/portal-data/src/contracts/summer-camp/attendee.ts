/**
 * Summer camp attendee summary rollups.
 */

import type { DietaryRestriction, FoodAllergy } from "./dietary";
import type { LodgingType } from "./lodging";
import type { RsvpStatus } from "./rsvp";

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
