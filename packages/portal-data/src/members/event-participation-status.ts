import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { runWithOrgLock } from "@playa-os/db/plan-limits";
import { eventParticipations, events, profileEditLogs, profiles } from "@playa-os/db/schema";
import { isDeadlockDetected } from "@playa-os/portal-infra/db/errors";
import { ConflictError, EventFullError, NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { and, asc, eq, sql } from "drizzle-orm";

import { releaseEventShiftSeats } from "../shifts/release-event-seats";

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
 * the old status.
 *
 * Confirming respects the event's capacity (null = unlimited): the event row is locked FOR UPDATE
 * and the confirmed rows are counted under that lock. At or over capacity the confirm is refused
 * with `EventFullError` (EVENT_FULL), so two organizers (or an organizer and a volunteer) can never fill the
 * last seat twice.
 *
 * Lock order: the org row (`runWithOrgLock`), then the participant's profiles row FOR UPDATE, then
 * the events row FOR UPDATE (confirm only), then the participation FOR NO KEY UPDATE, then
 * `releaseEventShiftSeats`, which locks shifts by id and then shift_signups. That
 * is the order admin member edits (org, profiles, rows) and self-registration (profiles, member
 * year, event, participation) take. The profiles row is locked explicitly because the audit-log
 * insert takes FOR KEY SHARE on it through `profile_edit_logs_profile_id_fkey`: taken that late,
 * after the event and participation, it would wait on a registration or cancel holding the
 * profile while that waits on the event or participation held here, a lock cycle. The
 * participation's profile is read unlocked first, then re-checked under the participation lock.
 * The participation lock is NO KEY UPDATE because a shift signup insert takes an implicit FOR KEY
 * SHARE on it through its foreign key; NO KEY UPDATE does not conflict with that, but still
 * blocks shift sign-up's FOR SHARE.
 *
 * Declining releases the volunteer's shift seats for this event in the same transaction.
 * Confirming and waitlisting do not.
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

  return withDecisionErrors(() =>
    runWithOrgLock(orgId, async (tx) => {
      const [owner] = await tx
        .select({ profileId: eventParticipations.profileId })
        .from(eventParticipations)
        .where(scope)
        .limit(1);
      if (!owner) throw new NotFoundError("Event participation", participationId);
      await lockParticipantProfile(tx, orgId, owner.profileId);

      const capacity = decision === "confirmed" ? await lockEventCapacity(tx, orgId, eventId) : null;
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
        .for("no key update", { of: eventParticipations });
      if (!row) throw new NotFoundError("Event participation", participationId);
      if (row.profileId !== owner.profileId) {
        throw new ConflictError("This participation changed while it was being decided. Try again.");
      }
      if (!canDecideParticipation(row.status, decision)) {
        throw new ConflictError(`A ${row.status} participation cannot be ${decision}.`);
      }
      if (capacity !== null) {
        const confirmed = await countConfirmedParticipations(tx, orgId, eventId);
        if (confirmed >= capacity) throw new EventFullError({ eventId, confirmed, capacity });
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

      // The seam decides from the locked row whether the volunteer still holds seats.
      await releaseEventShiftSeats(tx, { orgId, eventId, profileId: row.profileId });

      return { participationId, profileId: row.profileId, from: row.status, to: decision };
    }),
  );
}

/** Lock the participant's profiles row FOR UPDATE, in the order registrations take it. */
async function lockParticipantProfile(tx: Tx, orgId: string, profileId: string): Promise<void> {
  const [profile] = await tx
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), eq(profiles.id, profileId)))
    .limit(1)
    .for("update");
  if (!profile) throw new NotFoundError("Profile", profileId);
}

async function withDecisionErrors<T>(decide: () => Promise<T>): Promise<T> {
  try {
    return await decide();
  } catch (err) {
    // A lock cycle with a writer outside the shared order is safe to retry.
    if (isDeadlockDetected(err)) {
      throw new ConflictError("This participation is being changed by another request. Try again.");
    }
    throw err;
  }
}

/**
 * Lock one org-owned event row FOR UPDATE and return its capacity (null = unlimited). Another
 * org's event id is indistinguishable from a missing one.
 */
async function lockEventCapacity(tx: Tx, orgId: string, eventId: string): Promise<number | null> {
  const [event] = await tx
    .select({ capacity: events.capacity })
    .from(events)
    .where(and(eq(events.orgId, orgId), eq(events.id, eventId)))
    .limit(1)
    .for("update");
  if (!event) throw new NotFoundError("Event", eventId);
  return event.capacity;
}

/**
 * Confirmed participations of one event. Callers that act on the count hold the event row
 * FOR UPDATE, so no other confirm or registration can change it before they commit.
 */
export async function countConfirmedParticipations(
  executor: Tx | typeof dbAdmin,
  orgId: string,
  eventId: string,
): Promise<number> {
  const [row] = await executor
    .select({ count: sql<number>`count(*)::int` })
    .from(eventParticipations)
    .where(
      and(
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.eventId, eventId),
        eq(eventParticipations.status, "confirmed"),
      ),
    );
  return row?.count ?? 0;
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
