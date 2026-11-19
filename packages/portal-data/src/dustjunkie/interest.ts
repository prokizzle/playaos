import { dbAdmin } from "@playa-os/db/client";
import { campParticipationDetails, eventParticipations, memberCampYears, profiles } from "@playa-os/db/schema";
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
 * The event's own rows are the only source. `member_camp_years` is never read here: every annual
 * writer mirrors onto the year's main event, and the rows saved before that were copied by the
 * canonical backfill (playa-0i3qp.25).
 */
export async function listBikeInterestForEvent(orgId: string, eventId: string): Promise<BikeInterestRow[]> {
  const rows = await dbAdmin
    .select({
      userId: eventParticipations.profileId,
      wantsBikeRental: campParticipationDetails.wantsBikeRental,
      bikeTypePreference: campParticipationDetails.bikeTypePreference,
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
    .where(
      and(
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.eventId, eventId),
        inArray(eventParticipations.status, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
        or(isNull(eventParticipations.attendanceResponse), ne(eventParticipations.attendanceResponse, "not_attending")),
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
