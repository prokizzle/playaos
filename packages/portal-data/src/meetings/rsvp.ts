import type { DbSchema } from "@playa-os/db/client";
import { eventParticipations, MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import { events } from "@playa-os/db/schema/events";
import { meetingDateOptions, meetingRsvps, meetings } from "@playa-os/db/schema/meetings";
import { and, eq, inArray } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

interface RsvpContext {
  db: PostgresJsDatabase<DbSchema>;
  orgId: string;
  profileId: string;
  meetingId: string;
}

/**
 * The member has no participation in the meeting's event (ADR-132). An event meeting's RSVP inherits
 * the event and must reference the member's participation in it, so the write is refused up front
 * instead of failing the `meeting_rsvps_participation_same_event_fkey` constraint. A declined or
 * cancelled participation counts as none, and only a published event takes member writes (ADR-128:
 * drafts are admin-only, archived events read-only).
 */
export class MeetingRsvpNotParticipantError extends Error {
  constructor(public readonly meetingId: string) {
    super("Only participants of this meeting's event can respond to it");
    this.name = "MeetingRsvpNotParticipantError";
  }
}

/**
 * Keep the option, meeting, and authenticated member in the same camp. Returns false when the
 * option is missing; throws `MeetingRsvpNotParticipantError` for an event meeting the member does
 * not take part in.
 */
export async function setMeetingRsvp(input: RsvpContext & { dateOptionId: string }): Promise<boolean> {
  const { db, orgId, profileId, meetingId, dateOptionId } = input;
  return db.transaction(async (tx) => {
    const [option] = await tx
      .select({ id: meetingDateOptions.id, eventId: meetings.eventId })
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
    if (option.eventId) {
      const [participation] = await tx
        .select({ id: eventParticipations.id })
        .from(eventParticipations)
        .innerJoin(
          events,
          and(eq(events.id, eventParticipations.eventId), eq(events.orgId, orgId), eq(events.status, "published")),
        )
        .where(
          and(
            eq(eventParticipations.orgId, orgId),
            eq(eventParticipations.eventId, option.eventId),
            eq(eventParticipations.profileId, profileId),
            inArray(eventParticipations.status, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
          ),
        )
        .limit(1);
      if (!participation) throw new MeetingRsvpNotParticipantError(meetingId);
    }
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
