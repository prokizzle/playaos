import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";

import type { AttendanceResponse as ContractAttendanceResponse } from "../contracts/attendance";
import { assertParticipationDates } from "../participation/dates";
import { lockMemberYear } from "../participation/mirror";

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
 * Replace a member's attended-years history up to `throughYear` (playa-0i3qp.11.5.4). The history
 * is annual-only (ADR-132): this writes `member_camp_years` and nothing else. It never creates or
 * mirrors an event participation, so toggling a past year leaves that year's main event untouched.
 *
 * Only real changes are written: a year un-ticked while it read as attended becomes
 * `not_attending`, a newly ticked year becomes `attending`. Rewriting other years would bump their
 * `updatedAt` and let a stale annual answer outrank a newer event-side answer on a later mirror.
 *
 * Locks: the member-year lock on every touched year in ascending order (the lock
 * `writeParticipation` takes before the annual row), then the history rows FOR UPDATE. Run it on the
 * caller's transaction after the org and profile locks.
 */
export async function setAttendedYears(
  tx: Tx,
  target: { orgId: string; profileId: string },
  years: readonly number[],
  throughYear: number,
): Promise<void> {
  const { orgId, profileId } = target;
  // A year an event owns is not history: its attendance is the event participation, edited there.
  // Writing it here would stamp the annual row newer and let the mirror carry it onto the event.
  const owned = await eventOwnedYears(tx, orgId);
  const history = and(
    eq(memberCampYears.orgId, orgId),
    eq(memberCampYears.userId, profileId),
    lte(memberCampYears.year, throughYear),
  );
  const prior = await tx.select({ year: memberCampYears.year }).from(memberCampYears).where(history);
  const touched = [...new Set([...prior.map((row) => row.year), ...years])]
    .filter((year) => !owned.has(year))
    .sort((a, b) => a - b);
  if (touched.length === 0) return;
  for (const year of touched) await lockMemberYear(tx, { orgId, profileId, year });
  const existing = await tx
    .select({ year: memberCampYears.year, attendanceResponse: memberCampYears.attendanceResponse })
    .from(memberCampYears)
    .where(history)
    .for("update");
  const selected = new Set(years.filter((year) => !owned.has(year)));
  const attending = new Set(
    existing.filter((row) => row.attendanceResponse === "attending" && !owned.has(row.year)).map((row) => row.year),
  );
  const removed = [...attending].filter((year) => !selected.has(year));
  if (removed.length)
    await tx
      .update(memberCampYears)
      .set({ attendanceResponse: "not_attending", updatedAt: new Date().toISOString() })
      .where(
        and(
          eq(memberCampYears.orgId, orgId),
          eq(memberCampYears.userId, profileId),
          inArray(memberCampYears.year, removed),
        ),
      );
  for (const year of [...selected].filter((y) => !attending.has(y)).sort((a, b) => a - b))
    await upsertCampYear(profileId, year, orgId, { attendanceResponse: "attending" }, tx);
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
