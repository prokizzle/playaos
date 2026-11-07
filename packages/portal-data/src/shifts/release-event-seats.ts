import {
  hasShiftStarted,
  isActiveParticipationStatus,
  lockShiftRows,
  promoteShiftWaitlist,
  type Tx,
} from "@playa-os/db";
import { eventParticipations, events, shiftSignups, shifts } from "@playa-os/db/schema";
import { and, eq, inArray, isNull } from "drizzle-orm";

export interface ReleaseEventShiftSeatsInput {
  orgId: string;
  eventId: string;
  profileId: string;
}

export interface ReleaseEventShiftSeatsResult {
  /** The member's active and waitlisted signups that were removed. */
  releasedSignupIds: string[];
  /** Waitlisted signups (other members) promoted into the freed seats. */
  promotedSignupIds: string[];
}

/**
 * Whether a participation may hold its event's shifts: confirmed and not `not_attending`. Every
 * other state (pending, cancelled, declined, not attending) holds no seat. Re-exported so
 * participation writers share the rule instead of restating it.
 */
export { isActiveParticipationStatus };

const nothingReleased = (): ReleaseEventShiftSeatsResult => ({ releasedSignupIds: [], promotedSignupIds: [] });

/**
 * Release a member's seats on an event's shifts once they no longer participate (playa-0i3qp.5).
 *
 * Participation writers call this inside their own transaction after any write that can change
 * status or attendance, having locked the member's `event_participations` row FOR NO KEY UPDATE or
 * stronger: `writeParticipation`, `setMemberEventAttendance`, `cancelEventRegistration`
 * (members/event-registration.ts) and `decideEventParticipation` (members/event-participation-status.ts).
 * It decides for itself: while the row is still active (`isActiveParticipationStatus`) it is a
 * no-op, so the rule lives here and nowhere in the callers. The caller's lock blocks every signup
 * path (they take the same row FOR SHARE before the shift), so no new signup can appear while this
 * runs; the shift rows are then locked by id. Lock order: see `lockShiftForSignup`.
 *
 * Only shifts that have not started, in the event's timezone, are released: past shifts stay
 * as the member's history. Canceled (retained) rows hold no seat and are left alone. Each shift
 * that lost an occupying signup promotes its waitlist.
 */
export async function releaseEventShiftSeats(
  tx: Tx,
  input: ReleaseEventShiftSeatsInput,
): Promise<ReleaseEventShiftSeatsResult> {
  const { orgId, eventId, profileId } = input;
  const participation = await tx.query.eventParticipations.findFirst({
    columns: { status: true, attendanceResponse: true },
    where: and(
      eq(eventParticipations.orgId, orgId),
      eq(eventParticipations.eventId, eventId),
      eq(eventParticipations.profileId, profileId),
    ),
  });
  if (isActiveParticipationStatus(participation?.status, participation?.attendanceResponse)) return nothingReleased();

  const held = await tx
    .select({ shiftId: shiftSignups.shiftId })
    .from(shiftSignups)
    .innerJoin(shifts, and(eq(shifts.id, shiftSignups.shiftId), eq(shifts.orgId, orgId), eq(shifts.eventId, eventId)))
    .where(and(eq(shiftSignups.orgId, orgId), eq(shiftSignups.userId, profileId), isNull(shiftSignups.canceledAt)));
  if (!held.length) return nothingReleased();

  const event = await tx.query.events.findFirst({
    columns: { timezone: true },
    where: and(eq(events.orgId, orgId), eq(events.id, eventId)),
  });
  const timeZone = event?.timezone ?? undefined;
  const locked = await lockShiftRows(
    tx,
    orgId,
    held.map((row) => row.shiftId),
  );
  const futureShiftIds = locked
    .filter(
      (row) =>
        // Postgres returns uuids in lowercase; the caller's id may arrive in any case.
        row.event_id?.toLowerCase() === eventId.toLowerCase() &&
        !hasShiftStarted({ shiftDate: row.shift_date, startTime: row.start_time, timeZone }),
    )
    .map((row) => row.id);
  if (!futureShiftIds.length) return nothingReleased();

  const removed = await tx
    .delete(shiftSignups)
    .where(
      and(
        eq(shiftSignups.orgId, orgId),
        eq(shiftSignups.userId, profileId),
        inArray(shiftSignups.shiftId, futureShiftIds),
        isNull(shiftSignups.canceledAt),
      ),
    )
    .returning({ id: shiftSignups.id, shiftId: shiftSignups.shiftId, waitlistedAt: shiftSignups.waitlistedAt });

  const freed = [...new Set(removed.filter((row) => row.waitlistedAt === null).map((row) => row.shiftId))].sort();
  const promotedSignupIds: string[] = [];
  for (const shiftId of freed) {
    promotedSignupIds.push(...(await promoteShiftWaitlist(tx, orgId, shiftId, { timeZone })));
  }
  return { releasedSignupIds: removed.map((row) => row.id), promotedSignupIds };
}
