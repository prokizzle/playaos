import { dbAdmin } from "@playa-os/db/client";
import { eventParticipations } from "@playa-os/db/schema";
import { and, eq, inArray, isNull, ne, or, type SQL } from "drizzle-orm";

/**
 * A participation that still takes part in its event: confirmed, and not answered "not attending".
 * Pending, waitlisted, cancelled and declined rows do not count.
 */
export function activeParticipationCondition(): SQL {
  return and(
    eq(eventParticipations.status, "confirmed"),
    or(isNull(eventParticipations.attendanceResponse), ne(eventParticipations.attendanceResponse, "not_attending")),
  ) as SQL;
}

/**
 * The profile ids with an active participation in one event, optionally limited to `profileIds`.
 * Callers must already hold an admin context for `orgId`: this reads through dbAdmin.
 */
export async function listActiveEventParticipantIds(
  orgId: string,
  eventId: string,
  profileIds?: string[],
): Promise<Set<string>> {
  if (profileIds && profileIds.length === 0) return new Set();
  const rows = await dbAdmin
    .select({ profileId: eventParticipations.profileId })
    .from(eventParticipations)
    .where(
      and(
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.eventId, eventId),
        activeParticipationCondition(),
        ...(profileIds ? [inArray(eventParticipations.profileId, profileIds)] : []),
      ),
    );
  return new Set(rows.map((row) => row.profileId));
}
