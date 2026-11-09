import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, asc, eq, inArray } from "drizzle-orm";

import type { AttendanceResponse as ContractAttendanceResponse } from "../contracts/attendance";
import { assertParticipationDates } from "../participation/dates";

export type AttendanceResponse = ContractAttendanceResponse;

/** Arrival/departure window for a single member in a given year. */
export interface CampYearDates {
  arrival_date: string | null;
  departure_date: string | null;
}

/**
 * Fetch camp-year attendance rows for a set of users in a specific year.
 * Returns [] when userIds is empty (avoids an inArray([]) query).
 *
 * @deprecated Legacy annual authority (ADR-132). Resolve the request's event with
 * `getRequestEventContext` (portal) or `resolveEventScope`
 * (`@playa-os/portal-data/org/event-scope`) instead. New callers fail
 * `src/__tests__/legacy-camp-year-authority.test.ts`.
 */
export async function getCampYearsForUsers(
  userIds: string[],
  year: number,
  orgId: string,
): Promise<{ userId: string; arrivalDate: string | null; departureDate: string | null }[]> {
  if (userIds.length === 0) return [];
  return dbAdmin
    .select({
      userId: memberCampYears.userId,
      arrivalDate: memberCampYears.arrivalDate,
      departureDate: memberCampYears.departureDate,
    })
    .from(memberCampYears)
    .where(
      and(eq(memberCampYears.year, year), eq(memberCampYears.orgId, orgId), inArray(memberCampYears.userId, userIds)),
    );
}

/**
 * Build a userId → CampYearDates lookup from getCampYearsForUsers results.
 */
export function buildCampYearMap(
  rows: { userId: string; arrivalDate: string | null; departureDate: string | null }[],
): Map<string, CampYearDates> {
  return new Map(rows.map((r) => [r.userId, { arrival_date: r.arrivalDate, departure_date: r.departureDate }]));
}

/**
 * Upsert a member's camp year data.
 * Creates the row if it doesn't exist, merges fields if it does.
 *
 * DB unique index: `member_camp_years_user_id_year_org_id_key (user_id, year, org_id)`.
 *
 * @deprecated Legacy annual authority (ADR-132). Resolve the request's event with
 * `getRequestEventContext` (portal) or `resolveEventScope`
 * (`@playa-os/portal-data/org/event-scope`) instead. New callers fail
 * `src/__tests__/legacy-camp-year-authority.test.ts`.
 */
export async function upsertCampYear(
  userId: string,
  year: number,
  orgId: string,
  fields: Record<string, unknown> = {},
  tx?: Tx,
) {
  // Callers that write the annual row directly (not through writeParticipation) get the same date
  // check: `member_camp_years` has no constraint, and Postgres accepts noncanonical date text.
  assertParticipationDates(fields);
  const client = tx ?? dbAdmin;
  const values = {
    userId,
    year,
    orgId,
    ...fields,
    updatedAt: new Date().toISOString(),
  };

  return client
    .insert(memberCampYears)
    .values(values as typeof memberCampYears.$inferInsert)
    .onConflictDoUpdate({
      target: [memberCampYears.userId, memberCampYears.year, memberCampYears.orgId],
      set: { ...fields, updatedAt: new Date().toISOString() } as Partial<typeof memberCampYears.$inferInsert>,
    });
}

/**
 * Get a member's camp year data for a specific year.
 *
 * @deprecated Legacy annual authority (ADR-132). Resolve the request's event with
 * `getRequestEventContext` (portal) or `resolveEventScope`
 * (`@playa-os/portal-data/org/event-scope`) instead. New callers fail
 * `src/__tests__/legacy-camp-year-authority.test.ts`.
 */
export async function getCampYear(userId: string, year: number, orgId: string) {
  return dbAdmin.query.memberCampYears.findFirst({
    where: and(eq(memberCampYears.userId, userId), eq(memberCampYears.year, year), eq(memberCampYears.orgId, orgId)),
  });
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

/**
 * Check if a member is attending a given year (replaces is_attending_this_year).
 *
 * A member is considered "attending" only when attendance_response === "attending".
 *
 * @deprecated Legacy annual authority (ADR-132). Resolve the request's event with
 * `getRequestEventContext` (portal) or `resolveEventScope`
 * (`@playa-os/portal-data/org/event-scope`) instead. New callers fail
 * `src/__tests__/legacy-camp-year-authority.test.ts`.
 */
export async function isAttending(userId: string, year: number, orgId: string) {
  const row = await dbAdmin.query.memberCampYears.findFirst({
    where: and(eq(memberCampYears.userId, userId), eq(memberCampYears.year, year), eq(memberCampYears.orgId, orgId)),
  });

  return row?.attendanceResponse === "attending";
}
