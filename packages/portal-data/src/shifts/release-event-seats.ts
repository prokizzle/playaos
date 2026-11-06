import type { Tx } from "@playa-os/db";

export interface ReleaseEventShiftSeatsInput {
  orgId: string;
  eventId: string;
  profileId: string;
}

export interface ReleaseEventShiftSeatsResult {
  /** Shift signups this call released. */
  releasedSignupIds: string[];
  /** Waitlisted signups this call promoted into a freed seat. */
  promotedSignupIds: string[];
}

/**
 * Release one volunteer's shift seats for one event, inside the caller's transaction, when their
 * participation is no longer active. The body owns that rule (it reads the locked participation),
 * so callers invoke it after every participation write that can change status or attendance, each
 * after locking the event_participations row:
 * - `cancelEventRegistration` (members/event-registration.ts)
 * - `decideEventParticipation` (members/event-participation-status.ts), for every decision
 *
 * It is a no-op stub for now. Bead playa-0i3qp.5 (shift sign-up, owned by another session)
 * implements the body: lock the shift rows of the member's signups for this event (sorted by id),
 * release the future active and waitlisted signups (future in the event's timezone), and promote
 * waitlists into the freed seats. Scope every query to `orgId` and `eventId`.
 *
 * Global lock order, which every caller and the body must follow:
 * the org row (FOR UPDATE for organizer writes, FOR KEY SHARE for self-registration), then
 * profiles FOR UPDATE, then `lockMemberYear`, then the events row FOR UPDATE (registration,
 * cancellation and organizer confirms), then event_participations FOR NO KEY UPDATE, then shifts
 * by id, then shift_signups.
 * The participation lock is NO KEY UPDATE because a shift signup insert takes an implicit
 * FOR KEY SHARE on that row through its foreign key; NO KEY UPDATE does not conflict with that,
 * but it still blocks the explicit FOR SHARE that shift signup takes on the participation.
 */
export async function releaseEventShiftSeats(
  _tx: Tx,
  _input: ReleaseEventShiftSeatsInput,
): Promise<ReleaseEventShiftSeatsResult> {
  return { releasedSignupIds: [], promotedSignupIds: [] };
}
