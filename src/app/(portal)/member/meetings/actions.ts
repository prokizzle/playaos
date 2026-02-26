"use server";

import { EVENTS, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { logError } from "@/lib/errors/logger";
import { createClient } from "@/lib/supabase/server";

export async function rsvpToMeeting(meetingId: string, dateOptionId: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  // Upsert: if they already RSVPed to this meeting, update their choice
  const { error } = await supabase.from("meeting_rsvps").upsert(
    {
      meeting_id: meetingId,
      date_option_id: dateOptionId,
      user_id: user.id,
    },
    { onConflict: "meeting_id,user_id" },
  );

  if (error) {
    logError(error, { action: "rsvpToMeeting" });
    return;
  }

  invalidate.memberMeetings();
  invalidate.adminMeetings();
  track(user.id, EVENTS.MEETING_RSVP_CREATED, { meetingId, dateOptionId });
}

export async function cancelRsvp(meetingId: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  const { error } = await supabase.from("meeting_rsvps").delete().eq("meeting_id", meetingId).eq("user_id", user.id);

  if (error) {
    logError(error, { action: "cancelRsvp" });
    return;
  }

  invalidate.memberMeetings();
  invalidate.adminMeetings();
  track(user.id, EVENTS.MEETING_RSVP_CANCELLED, { meetingId });
}
