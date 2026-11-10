/**
 * Event capacity for writers that confirm participations on a member's behalf: application approval
 * and promote-to-active (playa-0i3qp.11.5.3). They follow the rule self-registration and organizer
 * confirms already enforce (`registerForEvent`, `decideEventParticipation`): the event row is held
 * FOR UPDATE, the confirmed rows are counted under it, and a confirm that would exceed
 * `events.capacity` (null = unlimited) is refused.
 *
 * Callers take the event row FOR UPDATE at the event step of the lock lattice
 * (context/knowledge/patterns/event-row-lock-order.md), in place of the FOR SHARE they take for any
 * other write. Taking FOR SHARE first and FOR UPDATE here would be an upgrade, and two such writers
 * would each wait for the other.
 */

import type { Tx } from "@playa-os/db";
import { eventParticipations, events } from "@playa-os/db/schema";
import { EventFullError } from "@playa-os/portal-infra/errors";
import { and, eq, inArray } from "drizzle-orm";

import { countConfirmedParticipations } from "../members/event-participation-status";
import { findMainEvents } from "./mirror";

/**
 * The event an approval-style write confirms a participation in: the application's event, or for
 * an annual one the year's single main event the writer mirrors onto. Null when it confirms none
 * (no main event, or more than one: the writer then mirrors nothing).
 */
export async function seatEventOf(
  tx: Pick<Tx, "select">,
  orgId: string,
  scope: { eventId: string | null; year: number },
): Promise<string | null> {
  if (scope.eventId) return scope.eventId;
  const mainEvents = await findMainEvents(tx, orgId, scope.year);
  return mainEvents.length === 1 ? (mainEvents[0] ?? null) : null;
}

/** A participation status an approval-style write moves to `confirmed`. */
export type ConfirmableStatus = "pending" | "waitlisted";

/**
 * The statuses an application approval confirms: a pending registration, and a waitlisted one, since
 * approving a waitlisted applicant admits them (playa-0i3qp.11.59). Promote-to-active keeps the
 * default, `pending` only.
 */
export const APPROVAL_CONFIRMS: readonly ConfirmableStatus[] = ["pending", "waitlisted"];

/**
 * Refuse with `EventFullError` (EVENT_FULL) when confirming `profileIds` in the event would take more seats than
 * it has. A profile with no participation, or one in a `confirms` status, takes a seat (the write
 * creates or confirms it); one already confirmed, or in any other status the write leaves alone, takes none.
 * An archived event is skipped: the writer refuses or skips that write itself.
 *
 * Call it with the event row already held FOR UPDATE by this transaction. The read here re-takes
 * that lock, which is a no-op for its holder, so the count stays true until commit.
 */
export async function assertEventSeats(
  tx: Tx,
  orgId: string,
  eventId: string,
  profileIds: readonly string[],
  confirms: readonly ConfirmableStatus[] = ["pending"],
): Promise<void> {
  // Postgres returns uuids lowercase; compare in that case so a caller's uppercase id is not charged twice.
  const ids = [...new Set(profileIds.map((id) => id.toLowerCase()))];
  if (ids.length === 0) return;
  const [event] = await tx
    .select({ capacity: events.capacity, status: events.status })
    .from(events)
    .where(and(eq(events.orgId, orgId), eq(events.id, eventId)))
    .limit(1)
    .for("update");
  if (!event || event.capacity === null || event.status === "archived") return;

  const held = await tx
    .select({ profileId: eventParticipations.profileId, status: eventParticipations.status })
    .from(eventParticipations)
    .where(
      and(
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.eventId, eventId),
        inArray(eventParticipations.profileId, ids),
      ),
    );
  const statusByProfile = new Map(held.map((row) => [row.profileId, row.status]));
  const needed = ids.filter((id) => {
    const status = statusByProfile.get(id);
    return status === undefined || (confirms as readonly string[]).includes(status);
  }).length;
  if (needed === 0) return;

  const confirmed = await countConfirmedParticipations(tx, orgId, eventId);
  if (confirmed + needed > event.capacity) {
    throw new EventFullError({ eventId, confirmed, capacity: event.capacity });
  }
}
