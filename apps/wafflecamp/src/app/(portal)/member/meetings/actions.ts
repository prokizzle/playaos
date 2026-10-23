"use server";

import { EVENTS, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { withErrorHandling } from "@/lib/errors/handler";
import type { Result } from "@/lib/errors/result";
import { requirePlayaosMember } from "@/lib/playaos/request";

export async function rsvpToMeeting(meetingId: string, dateOptionId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { domains, member } = await requirePlayaosMember();
      await domains.meetings.rsvp(meetingId, dateOptionId, member.id);

      invalidate.memberMeetings();
      invalidate.adminMeetings();
      track(member.id, EVENTS.MEETING_RSVP_CREATED, { meetingId, dateOptionId });
    },
    { action: "rsvpToMeeting" },
  );
}

export async function cancelRsvp(meetingId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { domains, member } = await requirePlayaosMember();
      await domains.meetings.cancelRsvp(meetingId, member.id);

      invalidate.memberMeetings();
      invalidate.adminMeetings();
      track(member.id, EVENTS.MEETING_RSVP_CANCELLED, { meetingId });
    },
    { action: "cancelRsvp" },
  );
}
