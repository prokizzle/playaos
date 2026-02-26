"use server";

import { render } from "@react-email/components";

import { EVENTS, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { createAndSendBroadcast, createAudienceWithContacts } from "@/lib/email/resend-broadcasts";
import { MeetingInvitationEmail } from "@/lib/email/templates/meeting-invitation";
import { logError, logInfo } from "@/lib/errors/logger";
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

  // Send notification emails (fire-and-forget)
  sendMeetingNotifications(supabase, {
    title,
    description: description || undefined,
    isMandatory,
    targetGroup,
    dateOptions,
  }).catch((err) => logError(err, { action: "createMeeting.sendNotifications" }));

  invalidate.adminMeetings();
  invalidate.memberMeetings();
  track(user.id, EVENTS.MEETING_CREATED, { meetingId: meeting.id, title });
}

async function sendMeetingNotifications(
  supabase: Awaited<ReturnType<typeof createClient>>,
  meeting: {
    title: string;
    description?: string;
    isMandatory: boolean;
    targetGroup: string;
    dateOptions: Array<{ starts_at: string; ends_at?: string; location?: string }>;
  },
) {
  const subject = `${meeting.isMandatory ? "[Required] " : ""}New Meeting: ${meeting.title}`;

  // Render template with Resend merge tag for personalized greeting
  const html = await render(
    MeetingInvitationEmail({
      firstName: "{{first_name}}",
      meetingTitle: meeting.title,
      meetingDescription: meeting.description,
      dateOptions: meeting.dateOptions,
      isMandatory: meeting.isMandatory,
    }),
  );

  // Determine broadcast target: use a Resend segment when available,
  // otherwise build a temporary audience from the DB query results.
  const segmentId = meeting.targetGroup === "admins" ? process.env.RESEND_SEGMENT_ADMINS : undefined;
  let audienceId: string | undefined;

  if (!segmentId) {
    // Build a member list for a temporary audience
    let members: Array<{ email: string; first_name: string | null; name: string | null }> | null;

    if (meeting.targetGroup === "virgin_burners") {
      const { data: virginApps } = await supabase
        .from("applications")
        .select("user_id")
        .eq("status", "approved")
        .eq("burning_man_before", false);

      const virginIds = (virginApps ?? []).map((a) => a.user_id);
      if (virginIds.length === 0) return;

      const currentYear = new Date().getFullYear();
      const { data } = await supabase
        .from("profiles")
        .select("email, first_name, name, member_camp_years!inner(year)")
        .eq("member_camp_years.year", currentYear)
        .in("id", virginIds);
      members = data;
    } else {
      // all_members — everyone attending this year
      const currentYear = new Date().getFullYear();
      const { data } = await supabase
        .from("profiles")
        .select("email, first_name, name, member_camp_years!inner(year)")
        .eq("member_camp_years.year", currentYear);
      members = data;
    }

    if (!members || members.length === 0) return;

    const contacts = members.map((m) => ({
      email: m.email,
      firstName: m.first_name || m.name?.split(" ")[0] || "Member",
    }));

    const result = await createAudienceWithContacts(`Meeting: ${meeting.title.slice(0, 40)}`, contacts);
    audienceId = result.audienceId;
  }

  const { broadcastId } = await createAndSendBroadcast({
    audienceId,
    segmentId,
    subject,
    html,
  });

  logInfo(`Meeting invitation broadcast ${broadcastId} sent`, {
    action: "sendMeetingNotifications",
  });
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
