import { soleMappedEventSql } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import {
  campParticipationDetails,
  eventParticipations,
  legacyCampYearDetails,
  memberCampYears,
  profiles,
} from "@playa-os/db/schema";
import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import { and, eq, inArray, isNull, ne, or } from "drizzle-orm";

import type { BikeInterestRow } from "./reservations";

/**
 * Every member's bike-interest answers for one camp year, with the profile
 * fields reservation matching needs (PLA-1180).
 *
 * Excludes members who declined the camp (`attendance_response = 'not_attending'`)
 * but keeps everyone else — attending, interested, undecided, or no answer yet —
 * since RSVPs trickle in. Mirrors Waffles' `listBikeInterestForYear`.
 *
 * `orgId` scopes both the join and the WHERE, so a profile from another camp can
 * never attach to this camp's row.
 */
export async function listBikeInterestForYear(orgId: string, year: number): Promise<BikeInterestRow[]> {
  const rows = await dbAdmin
    .select({
      userId: memberCampYears.userId,
      wantsBikeRental: memberCampYears.wantsBikeRental,
      bikeTypePreference: memberCampYears.bikeTypePreference,
      arrivalDate: memberCampYears.arrivalDate,
      name: profiles.name,
      email: profiles.email,
    })
    .from(memberCampYears)
    .innerJoin(profiles, and(eq(profiles.id, memberCampYears.userId), eq(profiles.orgId, orgId)))
    .where(
      and(
        eq(memberCampYears.orgId, orgId),
        eq(memberCampYears.year, year),
        // `<>` alone would also drop NULL (no answer yet), which must stay in.
        or(isNull(memberCampYears.attendanceResponse), ne(memberCampYears.attendanceResponse, "not_attending")),
      ),
    );

  return rows.map((row) => ({
    userId: row.userId,
    wantsBikeRental: row.wantsBikeRental,
    bikeTypePreference: row.bikeTypePreference,
    arrivalDate: row.arrivalDate,
    profiles: { name: row.name, email: row.email },
  }));
}

/**
 * The same answers for one canonical event (ADR-132). Interest lives on
 * `camp_participation_details`; arrival and attendance on `event_participations`.
 *
 * Declined and cancelled participations are dropped, as is an explicit
 * `not_attending`. Pending, waitlisted, undecided and unanswered rows stay in,
 * matching the annual rule above.
 *
 * Interim read fallback (playa-0i3qp.24): admin edits now also write the main
 * event's tables, but rows saved before that exist only in `member_camp_years`
 * until the backfill script in `scripts/sql/` is applied. For the year's main
 * event (the only event with a `legacy_camp_year_details` row for `year`), the
 * member's row for that year (same org) is used when the details row has no
 * answer or is older. When two events map to the year, neither falls back. Other events in the same year read details only, so
 * annual interest never leaks into a work weekend.
 */
export async function listBikeInterestForEvent(
  orgId: string,
  eventId: string,
  year: number,
): Promise<BikeInterestRow[]> {
  const rows = await dbAdmin
    .select({
      userId: eventParticipations.profileId,
      wantsBikeRental: campParticipationDetails.wantsBikeRental,
      bikeTypePreference: campParticipationDetails.bikeTypePreference,
      detailsUpdatedAt: campParticipationDetails.updatedAt,
      yearWantsBikeRental: memberCampYears.wantsBikeRental,
      yearBikeTypePreference: memberCampYears.bikeTypePreference,
      yearUpdatedAt: memberCampYears.updatedAt,
      mainEventId: legacyCampYearDetails.eventId,
      arrivalDate: eventParticipations.arrivalDate,
      name: profiles.name,
      email: profiles.email,
    })
    .from(eventParticipations)
    .innerJoin(profiles, and(eq(profiles.id, eventParticipations.profileId), eq(profiles.orgId, orgId)))
    .leftJoin(
      campParticipationDetails,
      and(
        eq(campParticipationDetails.participationId, eventParticipations.id),
        eq(campParticipationDetails.eventId, eventId),
        eq(campParticipationDetails.orgId, orgId),
      ),
    )
    .leftJoin(
      legacyCampYearDetails,
      and(
        eq(legacyCampYearDetails.orgId, orgId),
        eq(legacyCampYearDetails.eventId, eventId),
        eq(legacyCampYearDetails.sourceYear, year),
        // Only the year's sole camp-year mapping falls back; two mapped events both read details.
        soleMappedEventSql(orgId, eventId, year),
      ),
    )
    .leftJoin(
      memberCampYears,
      and(
        eq(memberCampYears.userId, eventParticipations.profileId),
        eq(memberCampYears.orgId, orgId),
        eq(memberCampYears.year, year),
      ),
    )
    .where(
      and(
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.eventId, eventId),
        inArray(eventParticipations.status, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
        or(isNull(eventParticipations.attendanceResponse), ne(eventParticipations.attendanceResponse, "not_attending")),
      ),
    );

  return rows.map((row) => {
    // Take both answers from one source so a preference never pairs with the other row's yes/no.
    const fromYear = row.mainEventId !== null && prefersYearAnswer(row);
    return {
      userId: row.userId,
      wantsBikeRental: fromYear ? row.yearWantsBikeRental : row.wantsBikeRental,
      bikeTypePreference: fromYear ? row.yearBikeTypePreference : row.bikeTypePreference,
      arrivalDate: row.arrivalDate,
      profiles: { name: row.name, email: row.email },
    };
  });
}

export interface AnswerSources {
  wantsBikeRental: boolean | null;
  detailsUpdatedAt: string | null;
  yearWantsBikeRental: boolean | null;
  yearUpdatedAt: string | null;
}

/** The year row answers when details have none, or when it is strictly newer. Ties go to details. */
export function prefersYearAnswer(row: AnswerSources): boolean {
  if (row.yearWantsBikeRental === null) return false;
  if (row.wantsBikeRental === null) return true;
  if (row.yearUpdatedAt === null || row.detailsUpdatedAt === null) return false;
  return Date.parse(row.yearUpdatedAt) > Date.parse(row.detailsUpdatedAt);
}
