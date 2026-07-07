"use server";

import { dbAdmin } from "@playa-os/db/client";
import { meetingRsvps } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { invalidate } from "@playa-os/portal-infra/cache";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq } from "drizzle-orm";

export async function rsvpToMeeting(meetingId: string, dateOptionId: string) {
  return withErrorHandling(
    async () => {
      const { profileId, orgId } = await requireOrgContext();

      // Upsert: if they already RSVPed to this meeting, update their choice
      await dbAdmin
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

      await dbAdmin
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
