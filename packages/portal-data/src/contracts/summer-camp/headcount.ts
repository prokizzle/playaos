/**
 * Summer camp daily headcount aggregation.
 */

import type { AttendeeArrivalDeparture } from "./arrival";
import { getAttendeesOnDate } from "./arrival";
import type { AttendeeDietaryProfile } from "./dietary";
import { type AttendeeMealRsvp, calculateMealHeadcount } from "./meals";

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
  mealRsvps: AttendeeMealRsvp[],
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
