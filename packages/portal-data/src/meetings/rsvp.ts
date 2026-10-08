import type { DbSchema } from "@playa-os/db/client";
import { meetingDateOptions, meetingRsvps, meetings } from "@playa-os/db/schema/meetings";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

interface RsvpContext {
  db: PostgresJsDatabase<DbSchema>;
  orgId: string;
  profileId: string;
  meetingId: string;
}

/** Keep the option, meeting, and authenticated member in the same camp. */
export async function setMeetingRsvp(input: RsvpContext & { dateOptionId: string }): Promise<boolean> {
  const { db, orgId, profileId, meetingId, dateOptionId } = input;
  return db.transaction(async (tx) => {
    const [option] = await tx
      .select({ id: meetingDateOptions.id })
      .from(meetingDateOptions)
      .innerJoin(meetings, and(eq(meetings.id, meetingDateOptions.meetingId), eq(meetings.orgId, orgId)))
      .where(
        and(
          eq(meetingDateOptions.id, dateOptionId),
          eq(meetingDateOptions.meetingId, meetingId),
          eq(meetingDateOptions.orgId, orgId),
          eq(meetings.isActive, true),
        ),
      )
      .for("share");
    if (!option) return false;
    const rows = await tx
      .insert(meetingRsvps)
      .values({ meetingId, dateOptionId, userId: profileId, orgId })
      .onConflictDoUpdate({
        target: [meetingRsvps.meetingId, meetingRsvps.userId],
        set: { dateOptionId },
        setWhere: eq(meetingRsvps.orgId, orgId),
      })
      .returning({ id: meetingRsvps.id });
    return rows.length > 0;
  });
}

/** Cancel only the acting member's response. Repeating cancellation is harmless. */
export async function cancelMeetingRsvp({ db, orgId, profileId, meetingId }: RsvpContext): Promise<void> {
  await db
    .delete(meetingRsvps)
    .where(
      and(eq(meetingRsvps.orgId, orgId), eq(meetingRsvps.userId, profileId), eq(meetingRsvps.meetingId, meetingId)),
    );
}
