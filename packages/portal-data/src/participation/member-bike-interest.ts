/**
 * One member's bike-rental answer for the scope an admin page rendered (ADR-132).
 *
 * - Event: read from the member's `camp_participation_details`, joined through their
 *   `event_participations` row in that event. A member with no participation there has no answer
 *   for the event, and the caller must not offer an edit (the scoped writer never creates one).
 * - Annual: read from the member's `member_camp_years` row for the rendered year.
 *
 * The two never mix: an event read uses the event's details only (playa-0i3qp.25).
 */

import { dbAdmin } from "@playa-os/db/client";
import { campParticipationDetails, eventParticipations, memberCampYears } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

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
  return readEventBikeInterest(orgId, scope.eventId, profileId);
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

async function readEventBikeInterest(orgId: string, eventId: string, profileId: string): Promise<MemberBikeInterest> {
  const [row] = await dbAdmin
    .select({
      wantsBikeRental: campParticipationDetails.wantsBikeRental,
      bikeTypePreference: campParticipationDetails.bikeTypePreference,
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
    .where(
      and(
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.eventId, eventId),
        eq(eventParticipations.profileId, profileId),
      ),
    )
    .limit(1);
  if (!row) return { participating: false };
  return { participating: true, wantsBikeRental: row.wantsBikeRental, bikeTypePreference: row.bikeTypePreference };
}
