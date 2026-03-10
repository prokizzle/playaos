"use server";

import { and, eq } from "drizzle-orm";

import { EVENTS, track } from "@/lib/analytics";
import { requireOrgContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { meetingRsvps } from "@/lib/drizzle/schema/schema";
import { withErrorHandling } from "@/lib/errors/handler";

export async function rsvpToMeeting(meetingId: string, dateOptionId: string) {
  return withErrorHandling(
    async () => {
      const { profileId, orgId } = await requireOrgContext();

      // Upsert: if they already RSVPed to this meeting, update their choice
      await db
        .insert(meetingRsvps)
        .values({
          meetingId,
          dateOptionId,
          userId: profileId,
          orgId,
        })
        .onConflictDoUpdate({
          target: [meetingRsvps.meetingId, meetingRsvps.userId],
          set: { dateOptionId },
        });

      invalidate.memberMeetings();
      invalidate.adminMeetings();
      track(profileId, EVENTS.MEETING_RSVP_CREATED, { meetingId, dateOptionId });
    },
    { action: "rsvpToMeeting" },
  );
}

export async function cancelRsvp(meetingId: string) {
  return withErrorHandling(
    async () => {
      const { profileId, orgId } = await requireOrgContext();

      await db
        .delete(meetingRsvps)
        .where(
          and(eq(meetingRsvps.meetingId, meetingId), eq(meetingRsvps.userId, profileId), eq(meetingRsvps.orgId, orgId)),
        );

      invalidate.memberMeetings();
      invalidate.adminMeetings();
      track(profileId, EVENTS.MEETING_RSVP_CANCELLED, { meetingId });
    },
    { action: "cancelRsvp" },
  );
}
