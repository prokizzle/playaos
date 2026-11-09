import { dbAdmin } from "@playa-os/db/client";
import { eventMemberDuesStatus, eventParticipations, memberCampYears, memberDuesStatus } from "@playa-os/db/schema";
import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import { and, asc, eq, inArray } from "drizzle-orm";

/**
 * The rendered scope a member-directory read is for (ADR-132). Structural so this package never
 * imports the portal's `RenderableEventScope`; that type satisfies it.
 */
export type DirectoryScope = { kind: "event"; event: { id: string }; year: number } | { kind: "annual"; year: number };

/** One member's attendance in the rendered scope. */
export interface DirectoryAttendance {
  arrivalDate: string | null;
  departureDate: string | null;
}

/**
 * Whether the viewer has paid base dues in the rendered scope: the event's dues on an event, the
 * camp year's dues on the annual path. Never the server clock's year.
 */
export async function hasPaidBaseDuesInScope(orgId: string, profileId: string, scope: DirectoryScope) {
  const [row] =
    scope.kind === "event"
      ? await dbAdmin
          .select({ hasPaidBaseDues: eventMemberDuesStatus.hasPaidBaseDues })
          .from(eventMemberDuesStatus)
          .where(
            and(
              eq(eventMemberDuesStatus.orgId, orgId),
              eq(eventMemberDuesStatus.userId, profileId),
              eq(eventMemberDuesStatus.eventId, scope.event.id),
            ),
          )
          .limit(1)
      : await dbAdmin
          .select({ hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues })
          .from(memberDuesStatus)
          .where(
            and(
              eq(memberDuesStatus.orgId, orgId),
              eq(memberDuesStatus.userId, profileId),
              eq(memberDuesStatus.year, scope.year),
            ),
          )
          .limit(1);
  return row?.hasPaidBaseDues === true;
}

/**
 * Members attending the rendered scope, keyed by profile id. An event reads its participations
 * (`attendance_response = 'attending'` and a member-visible status); the annual path reads that camp year's rows. Pass
 * `profileId` to read one member.
 */
export async function getDirectoryAttendance(
  orgId: string,
  scope: DirectoryScope,
  profileId?: string,
): Promise<Map<string, DirectoryAttendance>> {
  const rows =
    scope.kind === "event"
      ? await dbAdmin
          .select({
            profileId: eventParticipations.profileId,
            arrivalDate: eventParticipations.arrivalDate,
            departureDate: eventParticipations.departureDate,
          })
          .from(eventParticipations)
          .where(
            and(
              eq(eventParticipations.orgId, orgId),
              eq(eventParticipations.eventId, scope.event.id),
              eq(eventParticipations.attendanceResponse, "attending"),
              // Declined and cancelled rows can keep "attending"; they count as no participation.
              inArray(eventParticipations.status, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
              profileId ? eq(eventParticipations.profileId, profileId) : undefined,
            ),
          )
      : await dbAdmin
          .select({
            profileId: memberCampYears.userId,
            arrivalDate: memberCampYears.arrivalDate,
            departureDate: memberCampYears.departureDate,
          })
          .from(memberCampYears)
          .where(
            and(
              eq(memberCampYears.orgId, orgId),
              eq(memberCampYears.year, scope.year),
              eq(memberCampYears.attendanceResponse, "attending"),
              profileId ? eq(memberCampYears.userId, profileId) : undefined,
            ),
          );
  return new Map(
    rows.map((row) => [row.profileId, { arrivalDate: row.arrivalDate, departureDate: row.departureDate }]),
  );
}

/**
 * Camp years each member attended, for the directory's history badges. Annual on purpose
 * (ADR-132: directory `yearsAttended` stays year-based), so it is the same for every scope.
 * Pass `profileId` to read one member.
 */
export async function getDirectoryYearsAttended(orgId: string, profileId?: string): Promise<Map<string, number[]>> {
  const rows = await dbAdmin
    .select({ profileId: memberCampYears.userId, year: memberCampYears.year })
    .from(memberCampYears)
    .where(and(eq(memberCampYears.orgId, orgId), profileId ? eq(memberCampYears.userId, profileId) : undefined))
    .orderBy(asc(memberCampYears.year));
  return rows.reduce(
    (map, row) => map.set(row.profileId, [...(map.get(row.profileId) ?? []), row.year]),
    new Map<string, number[]>(),
  );
}
