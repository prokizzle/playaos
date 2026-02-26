"use server";

import { EVENTS, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { logError } from "@/lib/errors/logger";
import { createClient } from "@/lib/supabase/server";

export async function createMeeting(formData: FormData) {
  const supabase = await createClient();

  const title = formData.get("title") as string;
  const description = formData.get("description") as string;
  const isMandatory = formData.get("is_mandatory") === "on";
  const targetGroup = (formData.get("target_group") as string) || "all_members";
  const dateOptionsJson = formData.get("date_options") as string;

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  // Insert the meeting
  const { data: meeting, error: meetingError } = await supabase
    .from("meetings")
    .insert({
      title,
      description: description || null,
      is_mandatory: isMandatory,
      target_group: targetGroup,
      created_by: user.id,
      year: new Date().getFullYear(),
    })
    .select("id")
    .single();

  if (meetingError || !meeting) {
    logError(meetingError, { action: "createMeeting" });
    return;
  }

  // Insert date options
  let dateOptions: Array<{ starts_at: string; ends_at?: string; location?: string }> = [];
  try {
    dateOptions = JSON.parse(dateOptionsJson || "[]");
  } catch {
    logError(new Error("Invalid date_options JSON"), { action: "createMeeting" });
    return;
  }

  if (dateOptions.length > 0) {
    const { error: optionsError } = await supabase.from("meeting_date_options").insert(
      dateOptions.map((opt) => ({
        meeting_id: meeting.id,
        starts_at: opt.starts_at,
        ends_at: opt.ends_at || null,
        location: opt.location || null,
      })),
    );

    if (optionsError) {
      logError(optionsError, { action: "createMeeting.dateOptions" });
    }
  }

  // Meeting invitations / broadcasts are handled by a third-party service.

  invalidate.adminMeetings();
  invalidate.memberMeetings();
  track(user.id, EVENTS.MEETING_CREATED, { meetingId: meeting.id, title });
}

export async function deleteMeeting(meetingId: string) {
  const supabase = await createClient();

  const { error } = await supabase.from("meetings").update({ is_active: false }).eq("id", meetingId);

  if (error) {
    logError(error, { action: "deleteMeeting" });
    return;
  }

  invalidate.adminMeetings();
  invalidate.memberMeetings();
}
