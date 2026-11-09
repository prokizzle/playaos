import { dbAdmin } from "@playa-os/db/client";
import {
  campParticipationDetails,
  eventParticipations,
  memberCampYears,
  profiles,
  shelterAssignments,
  shelters,
} from "@playa-os/db/schema";
import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import { and, eq, exists, inArray, isNull, type SQL, sql } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";

import type { RenderableEventScope } from "@/lib/request-event-scope";

/**
 * The scope-specific reads behind GET /api/admin/members (ADR-132, playa-0i3qp.11.2.20).
 *
 * On an event, the list is the event's participants: a declined or cancelled participation counts
 * as none, as in `listProfiles`. Attendance, shelter wizard state and shelter assignments come from
 * that event. On the annual path they come from `member_camp_years` and the event-less shelters of
 * the scope's year. The server clock is never consulted.
 */

/** A member's attendance and shelter wizard state in the scope. */
export interface MemberScopeRow {
  userId: string;
  attendanceResponse: string | null;
  shelterWizardDone: boolean | null;
}

const visibleParticipation = (orgId: string, eventId: string) =>
  and(
    eq(eventParticipations.orgId, orgId),
    eq(eventParticipations.eventId, eventId),
    inArray(eventParticipations.status, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
  );

/**
 * Limits the list to the event's participants; the annual path lists every member.
 *
 * The caller puts this in a relational `profiles.findMany` `where`, which re-aliases every column
 * object in a raw `sql` template to `profiles` (so `event_participations.profile_id` became
 * `profiles.profile_id`). A select subquery is rendered on its own and keeps its table names.
 */
export function participantCondition(orgId: string, scope: RenderableEventScope): SQL | undefined {
  if (scope.kind !== "event") return undefined;
  return exists(
    new QueryBuilder()
      .select({ one: sql`1` })
      .from(eventParticipations)
      .where(and(eq(eventParticipations.profileId, profiles.id), visibleParticipation(orgId, scope.event.id))),
  );
}

/** The profiles attending in the scope. */
export async function attendingProfileIds(orgId: string, scope: RenderableEventScope): Promise<string[]> {
  if (scope.kind === "event") {
    const rows = await dbAdmin
      .select({ userId: eventParticipations.profileId })
      .from(eventParticipations)
      .where(and(visibleParticipation(orgId, scope.event.id), eq(eventParticipations.attendanceResponse, "attending")));
    return rows.map((r) => r.userId);
  }
  const rows = await dbAdmin.query.memberCampYears.findMany({
    columns: { userId: true },
    where: and(
      eq(memberCampYears.year, scope.year),
      eq(memberCampYears.orgId, orgId),
      eq(memberCampYears.attendanceResponse, "attending"),
    ),
  });
  return rows.map((r) => r.userId);
}

/** Attendance and shelter wizard state for the listed members in the scope. */
export async function memberScopeRows(
  orgId: string,
  scope: RenderableEventScope,
  memberIds: string[],
): Promise<MemberScopeRow[]> {
  if (scope.kind === "event") {
    return dbAdmin
      .select({
        userId: eventParticipations.profileId,
        attendanceResponse: eventParticipations.attendanceResponse,
        shelterWizardDone: campParticipationDetails.shelterWizardDone,
      })
      .from(eventParticipations)
      .leftJoin(
        campParticipationDetails,
        and(
          eq(campParticipationDetails.orgId, eventParticipations.orgId),
          eq(campParticipationDetails.eventId, eventParticipations.eventId),
          eq(campParticipationDetails.participationId, eventParticipations.id),
        ),
      )
      .where(and(visibleParticipation(orgId, scope.event.id), inArray(eventParticipations.profileId, memberIds)));
  }
  return dbAdmin.query.memberCampYears.findMany({
    columns: { userId: true, attendanceResponse: true, shelterWizardDone: true },
    where: and(
      eq(memberCampYears.year, scope.year),
      eq(memberCampYears.orgId, orgId),
      inArray(memberCampYears.userId, memberIds),
    ),
  });
}

/** The listed members' shelter assignments in the scope's shelters. */
export function memberShelterRows(orgId: string, scope: RenderableEventScope, memberIds: string[]) {
  return dbAdmin
    .select({ userId: shelterAssignments.userId, status: shelterAssignments.status })
    .from(shelterAssignments)
    .innerJoin(shelters, eq(shelterAssignments.shelterId, shelters.id))
    .where(
      and(
        eq(shelterAssignments.orgId, orgId),
        inArray(shelterAssignments.userId, memberIds),
        eq(shelters.orgId, orgId),
        scope.kind === "event"
          ? eq(shelters.eventId, scope.event.id)
          : and(isNull(shelters.eventId), eq(shelters.year, scope.year)),
      ),
    );
}
