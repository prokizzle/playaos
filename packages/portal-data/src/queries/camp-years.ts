import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, asc, eq, sql } from "drizzle-orm";

import type { AttendanceResponse as ContractAttendanceResponse } from "../contracts/attendance";

export type AttendanceResponse = ContractAttendanceResponse;

/** Arrival/departure window for a single member in a given year. */
export interface CampYearDates {
  arrival_date: string | null;
  departure_date: string | null;
}

/**
 * Build a userId → CampYearDates lookup from annual attendance rows.
 */
export function buildCampYearMap(
  rows: { userId: string; arrivalDate: string | null; departureDate: string | null }[],
): Map<string, CampYearDates> {
  return new Map(rows.map((r) => [r.userId, { arrival_date: r.arrivalDate, departure_date: r.departureDate }]));
}

/**
 * Years some org event owns, by `eventInYear`'s rule: an event's start year or its legacy camp-year
 * provenance (`legacy_camp_year_details.source_year`). One owner or several, the year's attendance
 * lives on event participations, so attendance history neither writes nor reads it annually.
 */
export async function eventOwnedYears(db: Pick<Tx, "execute">, orgId: string): Promise<Set<number>> {
  const rows = await db.execute<{ year: number }>(sql`
    SELECT extract(year FROM start_date)::int AS year FROM public.events
     WHERE org_id = ${orgId} AND start_date IS NOT NULL
    UNION
    SELECT source_year AS year FROM public.legacy_camp_year_details WHERE org_id = ${orgId}`);
  return new Set(rows.map((row) => Number(row.year)));
}

/** Event-owned years in which the member answered attending on any of that year's events. */
export async function eventAttendedYears(
  db: Pick<Tx, "execute">,
  orgId: string,
  profileId: string,
): Promise<Set<number>> {
  const rows = await db.execute<{ year: number }>(sql`
    SELECT extract(year FROM e.start_date)::int AS year
      FROM public.event_participations p
      JOIN public.events e ON e.org_id = p.org_id AND e.id = p.event_id
     WHERE p.org_id = ${orgId} AND p.profile_id = ${profileId} AND p.attendance_response = 'attending'
       AND e.start_date IS NOT NULL
    UNION
    SELECT l.source_year AS year
      FROM public.event_participations p
      JOIN public.legacy_camp_year_details l ON l.org_id = p.org_id AND l.event_id = p.event_id
     WHERE p.org_id = ${orgId} AND p.profile_id = ${profileId} AND p.attendance_response = 'attending'`);
  return new Set(rows.map((row) => Number(row.year)));
}

/**
 * Get all years a member has attended (replaces years_attended array).
 *
 * Non-throwing: returns [] on failure so it won't reject Promise.all callers.
 *
 * NOTE: This intentionally treats any camp year row as an attended year,
 * regardless of attendance_response, to preserve historical semantics
 * where years_attended was a simple list of years the member camped.
 */
export async function getYearsAttended(userId: string, orgId: string): Promise<number[]> {
  try {
    const rows = await dbAdmin.query.memberCampYears.findMany({
      columns: { year: true },
      where: and(eq(memberCampYears.userId, userId), eq(memberCampYears.orgId, orgId)),
      orderBy: [asc(memberCampYears.year)],
    });

    return rows.map((r) => r.year);
  } catch (error) {
    logError(error, { action: "getYearsAttended", extra: { userId, orgId } });
    return [];
  }
}
