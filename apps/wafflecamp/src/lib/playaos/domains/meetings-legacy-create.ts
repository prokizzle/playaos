import { render } from "@react-email/components";

import { createAndSendBroadcast, ensureContactsInAudience } from "@/lib/email/resend-broadcasts";
import { MeetingInvitationEmail } from "@/lib/email/templates/meeting-invitation";
import { ActionError } from "@/lib/errors/errors";
import { logError, logInfo } from "@/lib/errors/logger";
import { createClient } from "@/lib/supabase/server";

import type { MeetingCreateInput } from "./meetings";

export async function createLegacyMeeting(input: MeetingCreateInput, actorId: string): Promise<string> {
  const supabase = await createClient();
  const { title, description, isMandatory, targetGroup, dateOptions } = input;
  // Insert the meeting
  const { data: meeting, error: meetingError } = await supabase
    .from("meetings")
    .insert({
      title,
      description: description || null,
      is_mandatory: isMandatory,
      target_group: targetGroup,
      created_by: actorId,
      year: new Date().getFullYear(),
    })
    .select("id")
    .single();

  if (meetingError || !meeting) {
    throw new ActionError(meetingError?.message ?? "Failed to create meeting", "DATABASE");
  }

  // Insert date options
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

  return meeting.id;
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

  // Resend broadcasts use {{{FIRST_NAME|fallback}}} for personalization (triple braces, UPPER_SNAKE_CASE)
  const html = await render(
    MeetingInvitationEmail({
      firstName: "{{{FIRST_NAME|Member}}}",
      meetingTitle: meeting.title,
      meetingDescription: meeting.description,
      dateOptions: meeting.dateOptions,
      isMandatory: meeting.isMandatory,
    }),
  );

  // Determine broadcast target: use a Resend segment when available,
  // otherwise build a temporary audience from the DB query results.
  const segmentId = meeting.targetGroup === "admins" ? process.env.RESEND_SEGMENT_ADMINS?.trim() : undefined;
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

    const result = await ensureContactsInAudience(contacts);
    audienceId = result.audienceId;
  }

  const { broadcastId } = await createAndSendBroadcast({
    name: `Meeting: ${meeting.title.slice(0, 40)}`,
    audienceId,
    segmentId,
    subject,
    html,
  });

  logInfo(`Meeting invitation broadcast ${broadcastId} sent`, {
    action: "sendMeetingNotifications",
  });
}
