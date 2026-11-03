import type { DbSchema } from "@playa-os/db/client";
import { eventParticipations, events } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

type Db = Pick<PostgresJsDatabase<DbSchema>, "select">;

/**
 * Whether a member may hold a place in an event-linked shelter: the event is published and their
 * participation is confirmed and attending. Locks the participation row (FOR SHARE) so a concurrent
 * opt-out cannot interleave with the caller's write; call it inside the mutation transaction.
 */
export async function hasEventShelterEligibility(
  tx: Db,
  input: { orgId: string; eventId: string; profileId: string },
): Promise<boolean> {
  const [row] = await tx
    .select({ id: eventParticipations.id })
    .from(eventParticipations)
    .innerJoin(
      events,
      and(eq(events.id, eventParticipations.eventId), eq(events.orgId, input.orgId), eq(events.status, "published")),
    )
    .where(
      and(
        eq(eventParticipations.orgId, input.orgId),
        eq(eventParticipations.eventId, input.eventId),
        eq(eventParticipations.profileId, input.profileId),
        eq(eventParticipations.status, "confirmed"),
        eq(eventParticipations.attendanceResponse, "attending"),
      ),
    )
    .for("share")
    .limit(1);
  return !!row;
}
