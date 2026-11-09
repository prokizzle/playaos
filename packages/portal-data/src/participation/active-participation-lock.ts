import type { Tx } from "@playa-os/db";
import { eventParticipations } from "@playa-os/db/schema";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { and, eq, isNull, ne, or } from "drizzle-orm";

/**
 * A profile that takes part in an event: a confirmed participation that has not answered
 * `not_attending`. Rows that key a member to `event_participations` (a shopping item's assignee, a
 * bike rental) require it.
 *
 * The participation row is held FOR SHARE until commit. FOR KEY SHARE (the lock the write's foreign
 * key takes) would not be enough: `setMemberEventAttendance` takes the row FOR NO KEY UPDATE, which
 * does not conflict with KEY SHARE, so the member could answer `not_attending` between this check
 * and the write. SHARE conflicts with it, so the answer and the write serialize. Attendance writers
 * lock only shifts and signups after the participation, nothing a caller holds before it. Take it
 * after the event, as the lattice orders them (context/knowledge/patterns/event-row-lock-order.md).
 *
 * Throws `ValidationError(message)` when the profile does not take part.
 */
export async function lockActiveParticipation(
  tx: Pick<Tx, "select">,
  orgId: string,
  eventId: string,
  profileId: string,
  message: string,
): Promise<void> {
  const [row] = await tx
    .select({ id: eventParticipations.profileId })
    .from(eventParticipations)
    .where(
      and(
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.eventId, eventId),
        eq(eventParticipations.profileId, profileId),
        eq(eventParticipations.status, "confirmed"),
        or(isNull(eventParticipations.attendanceResponse), ne(eventParticipations.attendanceResponse, "not_attending")),
      ),
    )
    .limit(1)
    .for("share");
  if (!row) throw new ValidationError(message);
}
