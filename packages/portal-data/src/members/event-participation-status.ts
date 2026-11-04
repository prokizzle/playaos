import { dbAdmin } from "@playa-os/db/client";
import { runWithOrgLock } from "@playa-os/db/plan-limits";
import { eventParticipations, events, profileEditLogs, profiles } from "@playa-os/db/schema";
import { ConflictError, NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { and, asc, eq, sql } from "drizzle-orm";

type EventParticipationStatus = typeof eventParticipations.$inferSelect.status;

/** The decisions an organizer can make on a participation. */
export const PARTICIPATION_DECISIONS = ["confirmed", "waitlisted", "declined"] as const;
export type ParticipationDecision = (typeof PARTICIPATION_DECISIONS)[number];

/**
 * Undecided rows an organizer can act on. `legacy_unknown` is backfilled history with no
 * source status. A waitlisted row can be confirmed or declined, but not waitlisted again.
 * Confirmed, declined and cancelled rows are decided and are left alone here.
 */
const DECIDABLE_FROM: Record<ParticipationDecision, readonly EventParticipationStatus[]> = {
  confirmed: ["pending", "legacy_unknown", "waitlisted"],
  waitlisted: ["pending", "legacy_unknown"],
  declined: ["pending", "legacy_unknown", "waitlisted"],
};

export function canDecideParticipation(from: EventParticipationStatus, decision: ParticipationDecision): boolean {
  return DECIDABLE_FROM[decision].includes(from);
}

export interface DecideEventParticipationInput {
  orgId: string;
  eventId: string;
  participationId: string;
  decision: ParticipationDecision;
  /** Profile id of the organizer making the decision, recorded in the audit log. */
  editorProfileId: string;
}

export interface ParticipationDecisionResult {
  participationId: string;
  profileId: string;
  from: EventParticipationStatus;
  to: ParticipationDecision;
}

/**
 * Move one participation of one camp event to an organizer's decision, and audit-log it in
 * the same transaction. The row is locked, so two organizers deciding at once cannot both read
 * the old status. The org row is locked before it, the order admin member edits use (org, then
 * profiles, then the participation), so the audit-log insert never waits on an org lock while
 * holding a participation an admin edit is waiting for.
 */
export async function decideEventParticipation(
  input: DecideEventParticipationInput,
): Promise<ParticipationDecisionResult> {
  const { orgId, eventId, participationId, decision, editorProfileId } = input;
  const scope = and(
    eq(eventParticipations.orgId, orgId),
    eq(eventParticipations.eventId, eventId),
    eq(eventParticipations.id, participationId),
  );

  return runWithOrgLock(orgId, async (tx) => {
    const [row] = await tx
      .select({
        id: eventParticipations.id,
        profileId: eventParticipations.profileId,
        status: eventParticipations.status,
        eventName: events.name,
      })
      .from(eventParticipations)
      .innerJoin(events, and(eq(events.id, eventParticipations.eventId), eq(events.orgId, orgId)))
      .where(scope)
      .limit(1)
      .for("update", { of: eventParticipations });
    if (!row) throw new NotFoundError("Event participation", participationId);
    if (!canDecideParticipation(row.status, decision)) {
      throw new ConflictError(`A ${row.status} participation cannot be ${decision}.`);
    }

    await tx
      .update(eventParticipations)
      .set({ status: decision, decidedAt: sql`now()` })
      .where(and(scope, eq(eventParticipations.status, row.status)));

    await tx.insert(profileEditLogs).values({
      orgId,
      profileId: row.profileId,
      editorUserId: editorProfileId,
      // Flat `{ field: { from, to } }`, the shape the member edit history renders.
      changes: { [`${row.eventName} participation`]: { from: row.status, to: decision } },
    });

    return { participationId, profileId: row.profileId, from: row.status, to: decision };
  });
}

export interface EventRosterRow {
  id: string;
  profileId: string;
  name: string | null;
  email: string | null;
  status: EventParticipationStatus;
  attendanceResponse: string | null;
}

/** One camp event's participants with their names, earliest participation first. */
export async function listEventRoster(orgId: string, eventId: string): Promise<EventRosterRow[]> {
  return dbAdmin
    .select({
      id: eventParticipations.id,
      profileId: eventParticipations.profileId,
      name: profiles.name,
      email: profiles.email,
      status: eventParticipations.status,
      attendanceResponse: eventParticipations.attendanceResponse,
    })
    .from(eventParticipations)
    .innerJoin(profiles, and(eq(profiles.id, eventParticipations.profileId), eq(profiles.orgId, orgId)))
    .where(and(eq(eventParticipations.orgId, orgId), eq(eventParticipations.eventId, eventId)))
    .orderBy(asc(eventParticipations.createdAt), asc(eventParticipations.id));
}
