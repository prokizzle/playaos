import type { SupabaseClient } from "@supabase/supabase-js";

import type { AttendanceResponse } from "@/lib/contracts/attendance";

/**
 * The roster behind `daily_headcount.unknown_dates`.
 *
 * The view publishes only a scalar count, so every screen that wanted the
 * underlying people re-derived the population by hand — and each one got a
 * different answer. This module is the single definition; keep it byte-for-byte
 * aligned with the `attendees` CTE in
 * supabase/migrations/00292_daily_headcount_unknown_and_projected.sql:
 *
 *   from member_camp_years cy
 *   join profiles p on p.id = cy.user_id
 *   where cy.year = <year>
 *     and p.role = any (array['member', 'admin'])
 *     and cy.attendance_response = 'attending'
 *
 * plus the view's `dates_unknown` predicate:
 *   (cy.arrival_date is null or cy.departure_date is null)
 *
 * Deliberately NOT filtered on `profiles.status`: the view never consults it,
 * and status tracks the application lifecycle, not membership. Gating on
 * status = 'active' both admits applicants and drops attending members sitting
 * in another status — who are still counted in the food projection.
 */

/** Roles the headcount views treat as camp population. */
export const HEADCOUNT_ATTENDEE_ROLES = ["member", "admin"] as const;

const ATTENDING: AttendanceResponse = "attending";

export interface AttendeeMissingTravelDates {
  id: string;
  email: string;
  first_name: string | null;
  name: string | null;
  arrival_date: string | null;
  departure_date: string | null;
}

export type MissingTravelDatesResult =
  | { members: AttendeeMissingTravelDates[]; error?: undefined }
  | { members?: undefined; error: string };

/**
 * The year the headcount views operate on.
 *
 * The views hardcode `extract(year from current_date)`, so anything comparing
 * against them must use the calendar year too — not `getOperationalCampYear()`,
 * which can point at a future planning year and would silently return a roster
 * that cannot be reconciled with `unknown_dates`.
 */
export function getHeadcountYear(now: Date = new Date()): number {
  return now.getFullYear();
}

interface CampYearDates {
  user_id: string;
  arrival_date: string | null;
  departure_date: string | null;
}

/**
 * Members who said they are attending this year but have not supplied a full
 * set of travel dates. Ordered by name.
 */
export async function listAttendeesMissingTravelDates(
  supabase: SupabaseClient,
  year: number,
): Promise<MissingTravelDatesResult> {
  const { data: campYears, error: campYearError } = await supabase
    .from("member_camp_years")
    .select("user_id, arrival_date, departure_date")
    .eq("year", year)
    .eq("attendance_response", ATTENDING);

  // A failed query must not read as "everybody has confirmed their dates".
  if (campYearError) return { error: campYearError.message };

  const missing = ((campYears ?? []) as CampYearDates[]).filter((cy) => !cy.arrival_date || !cy.departure_date);
  if (missing.length === 0) return { members: [] };

  const datesByUserId = new Map(missing.map((cy) => [cy.user_id, cy]));

  const { data: profiles, error: profileError } = await supabase
    .from("profiles")
    .select("id, email, first_name, name")
    .in("id", [...datesByUserId.keys()])
    .in("role", [...HEADCOUNT_ATTENDEE_ROLES])
    .order("name");

  if (profileError) return { error: profileError.message };

  const members = ((profiles ?? []) as Array<Omit<AttendeeMissingTravelDates, "arrival_date" | "departure_date">>).map(
    (profile) => {
      const dates = datesByUserId.get(profile.id);
      return {
        id: profile.id,
        email: profile.email,
        first_name: profile.first_name,
        name: profile.name,
        arrival_date: dates?.arrival_date ?? null,
        departure_date: dates?.departure_date ?? null,
      };
    },
  );

  return { members };
}

export interface TravelDates {
  arrival_date: string | null;
  departure_date: string | null;
}

/**
 * Whether a stay covers `date` (YYYY-MM-DD, lexicographically comparable).
 *
 * A member with an unknown date is NOT present. Expressing this as two
 * PostgREST `.or()` calls produces
 *   (arrival IS NULL OR arrival <= d) AND (departure IS NULL OR departure >= d)
 * which every date-less row satisfies on every date — the bug this replaces.
 */
export function isPresentOnDate(dates: TravelDates, date: string): boolean {
  return Boolean(
    dates.arrival_date && dates.departure_date && dates.arrival_date <= date && dates.departure_date >= date,
  );
}

/** The `dates_unknown` predicate from the daily_headcount view. */
export function hasUnknownTravelDates(dates: TravelDates): boolean {
  return !dates.arrival_date || !dates.departure_date;
}

/** Split of the roster used by the summary tiles. */
export function summarizeMissingTravelDates(members: readonly AttendeeMissingTravelDates[]) {
  return {
    total: members.length,
    missingArrival: members.filter((m) => !m.arrival_date).length,
    missingDeparture: members.filter((m) => !m.departure_date).length,
    missingBoth: members.filter((m) => !m.arrival_date && !m.departure_date).length,
  };
}
