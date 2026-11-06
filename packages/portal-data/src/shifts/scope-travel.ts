import { dbAdmin } from "@playa-os/db/client";
import { eventParticipations, memberCampYears } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

import type { ShiftScope } from "./scope";

/** A member's travel window for a shift scope, plus whether they may take that scope's shifts. */
export interface ShiftScopeTravel {
  arrivalDate: string | null;
  departureDate: string | null;
  /** Event path: a confirmed, not-declined participation. Annual path: always true. */
  participates: boolean;
}

/**
 * Travel dates for a member in a shift scope (ADR-132).
 *
 * Event path: the member's `event_participations` row for that event, with the same
 * participation rule as `signUpMemberForShift` (confirmed and not `not_attending`).
 * Annual path: the member's `member_camp_years` row for the scope year.
 */
export async function getShiftScopeTravel(
  orgId: string,
  profileId: string,
  scope: ShiftScope,
): Promise<ShiftScopeTravel> {
  if (scope.eventId) {
    const participation = await dbAdmin.query.eventParticipations.findFirst({
      columns: { arrivalDate: true, departureDate: true, attendanceResponse: true, status: true },
      where: and(
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.eventId, scope.eventId),
        eq(eventParticipations.profileId, profileId),
      ),
    });
    return {
      arrivalDate: participation?.arrivalDate ?? null,
      departureDate: participation?.departureDate ?? null,
      participates: participation?.status === "confirmed" && participation.attendanceResponse !== "not_attending",
    };
  }
  const travel = await dbAdmin.query.memberCampYears.findFirst({
    where: and(
      eq(memberCampYears.orgId, orgId),
      eq(memberCampYears.userId, profileId),
      eq(memberCampYears.year, scope.year),
    ),
  });
  return { arrivalDate: travel?.arrivalDate ?? null, departureDate: travel?.departureDate ?? null, participates: true };
}
