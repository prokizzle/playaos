/**
 * One member's bike-rental answer for the scope an admin page rendered (ADR-132).
 *
 * - Event: read from the member's `camp_participation_details`, joined through their
 *   `event_participations` row in that event. A member with no participation there has no answer
 *   for the event, and the caller must not offer an edit (the scoped writer never creates one).
 * - Annual: read from the member's `member_camp_years` row for the rendered year.
 *
 * Interim read fallback (playa-0i3qp.24/.25), the same rule as `listBikeInterestForEvent`: for the
 * year's main event (the only event with a `legacy_camp_year_details` row for `year`), the member's
 * annual row for that year is used when the details row has no answer or is older. Other events in
 * the same year, and every event when two map to the year, read details only, so annual interest
 * never leaks into a work weekend.
 */

import { soleMappedEventSql } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import {
  campParticipationDetails,
  eventParticipations,
  legacyCampYearDetails,
  memberCampYears,
} from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

import { prefersYearAnswer } from "../dustjunkie/interest";

/** The rendered scope: an event (with its camp year) or the annual year alone. */
export interface MemberBikeInterestScope {
  eventId: string | null;
  year: number;
}

export type MemberBikeInterest =
  | { participating: false }
  | { participating: true; wantsBikeRental: boolean | null; bikeTypePreference: string | null };

export async function readMemberBikeInterest(
  orgId: string,
  scope: MemberBikeInterestScope,
  profileId: string,
): Promise<MemberBikeInterest> {
  if (scope.eventId === null) return readAnnualBikeInterest(orgId, scope.year, profileId);
  return readEventBikeInterest(orgId, { eventId: scope.eventId, year: scope.year }, profileId);
}

async function readAnnualBikeInterest(orgId: string, year: number, profileId: string): Promise<MemberBikeInterest> {
  const [row] = await dbAdmin
    .select({
      wantsBikeRental: memberCampYears.wantsBikeRental,
      bikeTypePreference: memberCampYears.bikeTypePreference,
    })
    .from(memberCampYears)
    .where(and(eq(memberCampYears.orgId, orgId), eq(memberCampYears.userId, profileId), eq(memberCampYears.year, year)))
    .limit(1);
  // No annual row yet still means "no answer", as before: the annual writer creates the row.
  return {
    participating: true,
    wantsBikeRental: row?.wantsBikeRental ?? null,
    bikeTypePreference: row?.bikeTypePreference ?? null,
  };
}

async function readEventBikeInterest(
  orgId: string,
  scope: { eventId: string; year: number },
  profileId: string,
): Promise<MemberBikeInterest> {
  const { eventId, year } = scope;
  const [row] = await dbAdmin
    .select({
      wantsBikeRental: campParticipationDetails.wantsBikeRental,
      bikeTypePreference: campParticipationDetails.bikeTypePreference,
      detailsUpdatedAt: campParticipationDetails.updatedAt,
      yearWantsBikeRental: memberCampYears.wantsBikeRental,
      yearBikeTypePreference: memberCampYears.bikeTypePreference,
      yearUpdatedAt: memberCampYears.updatedAt,
      mainEventId: legacyCampYearDetails.eventId,
    })
    .from(eventParticipations)
    .leftJoin(
      campParticipationDetails,
      and(
        eq(campParticipationDetails.orgId, orgId),
        eq(campParticipationDetails.eventId, eventId),
        eq(campParticipationDetails.participationId, eventParticipations.id),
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
        eq(memberCampYears.orgId, orgId),
        eq(memberCampYears.userId, eventParticipations.profileId),
        eq(memberCampYears.year, year),
      ),
    )
    .where(
      and(
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.eventId, eventId),
        eq(eventParticipations.profileId, profileId),
      ),
    )
    .limit(1);
  if (!row) return { participating: false };

  // Take both answers from one source so a preference never pairs with the other row's yes/no.
  const fromYear = row.mainEventId !== null && prefersYearAnswer(row);
  return {
    participating: true,
    wantsBikeRental: fromYear ? row.yearWantsBikeRental : row.wantsBikeRental,
    bikeTypePreference: fromYear ? row.yearBikeTypePreference : row.bikeTypePreference,
  };
}
