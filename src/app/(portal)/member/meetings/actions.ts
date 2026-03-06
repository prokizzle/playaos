"use server";

import { and, eq } from "drizzle-orm";

import { EVENTS, track } from "@/lib/analytics";
import { requireOrgContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { meetingRsvps } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

export async function rsvpToMeeting(meetingId: string, dateOptionId: string) {
  const { profileId, orgId } = await requireOrgContext();

  // Upsert: if they already RSVPed to this meeting, update their choice
  try {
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
  } catch (err) {
    logError(err, { action: "rsvpToMeeting" });
    return;
  }

  invalidate.memberMeetings();
  invalidate.adminMeetings();
  track(profileId, EVENTS.MEETING_RSVP_CREATED, { meetingId, dateOptionId });
}

export async function cancelRsvp(meetingId: string) {
  const { profileId, orgId } = await requireOrgContext();

  try {
    await db
      .delete(meetingRsvps)
      .where(
        and(
          eq(meetingRsvps.meetingId, meetingId),
          eq(meetingRsvps.userId, profileId),
          eq(meetingRsvps.orgId, orgId),
        ),
      );
  } catch (err) {
    logError(err, { action: "cancelRsvp" });
    return;
  }

  invalidate.memberMeetings();
  invalidate.adminMeetings();
  track(profileId, EVENTS.MEETING_RSVP_CANCELLED, { meetingId });
}
