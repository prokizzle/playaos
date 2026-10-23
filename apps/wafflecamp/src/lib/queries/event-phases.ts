import type { SupabaseClient } from "@supabase/supabase-js";

import { logError } from "@/lib/errors/logger";

/** Build week starts this many days before burn week */
export const BUILD_WEEK_OFFSET_DAYS = 7;

/** Strike extends this many days after burn week ends */
export const STRIKE_OFFSET_DAYS = 3;

export interface EventPhaseDates {
  buildWeek: { start: string; end: string };
  burnWeek: { start: string; end: string };
  strike: { start: string; end: string };
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + days);
  return d.toISOString().split("T")[0];
}

/**
 * Fetch the burn week system date and compute all event phase date ranges.
 * Build week and strike are derived from burn week using fixed offsets.
 * Returns null if no burn_week date is configured for the given year.
 */
export async function getEventPhaseDates(supabase: SupabaseClient, year?: number): Promise<EventPhaseDates | null> {
  const targetYear = year ?? new Date().getFullYear();

  const { data, error } = await supabase
    .from("important_dates")
    .select("date, end_date")
    .eq("slug", "burn_week")
    .eq("year", targetYear)
    .maybeSingle();

  // Rethrow unexpected errors (connectivity, permissions) — only treat "no rows" as null
  if (error) {
    logError(error, { action: "getEventPhaseDates" });
    throw error;
  }

  if (!data) {
    return null;
  }

  const burnStart = data.date;
  const burnEnd = data.end_date;

  if (!burnEnd) {
    logError(new Error(`No burn_week end_date found for year ${targetYear}`), { action: "getEventPhaseDates" });
    return null;
  }

  return buildEventPhaseDates(burnStart, burnEnd);
}

/** Convert EventPhaseDates to the flat EventDateRange shape used by UI components. */
export function toEventDateRange(phases: EventPhaseDates) {
  return {
    rangeStart: phases.buildWeek.start,
    rangeEnd: phases.strike.end,
    burnWeekStart: phases.burnWeek.start,
    burnWeekEnd: phases.burnWeek.end,
  };
}

/** Shared phase offsets for legacy and REST date sources. */
export function buildEventPhaseDates(burnStart: string, burnEnd: string): EventPhaseDates {
  return {
    buildWeek: {
      start: addDays(burnStart, -BUILD_WEEK_OFFSET_DAYS),
      end: addDays(burnStart, -1),
    },
    burnWeek: {
      start: burnStart,
      end: burnEnd,
    },
    strike: {
      start: addDays(burnEnd, 1),
      end: addDays(burnEnd, STRIKE_OFFSET_DAYS),
    },
  };
}
