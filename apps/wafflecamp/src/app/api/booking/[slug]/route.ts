import { type NextRequest, NextResponse } from "next/server";

import { format, parseISO } from "date-fns";
import { toZonedTime } from "date-fns-tz";
import { z } from "zod";

import { assertApplicationProfileSync } from "@/lib/contracts";
import { sendEmail } from "@/lib/email/client";
import { InterviewConfirmationEmail } from "@/lib/email/templates/interview-confirmation";
import { logError } from "@/lib/errors/logger";
import { createCalendarEvent } from "@/lib/google/calendar";
import { getValidGoogleAccessToken } from "@/lib/google/tokens";
import { pushNoop, sendPush } from "@/lib/notifications/push";
import { resolveBackend } from "@/lib/playaos/flag";
import { selectInterviewer } from "@/lib/scheduling/slots";
import { getEmailSendProps } from "@/lib/storyblok/email-content";
import { createServiceClient } from "@/lib/supabase/server";

const bookingSchema = z.object({
  applicationId: z.string().uuid(),
  slotStart: z.string().datetime(),
  candidateName: z.string().min(1),
  candidateEmail: z.string().email(),
  candidateTimezone: z.string(),
  interviewerId: z.string().uuid().optional(),
});

export async function POST(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  if (resolveBackend("applications") === "playaos") {
    return NextResponse.json(
      { error: "This booking link has been replaced. Please request a new interview invitation." },
      { status: 410 },
    );
  }
  const { slug } = await params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = bookingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Validation failed", details: parsed.error.flatten() }, { status: 400 });
  }

  const { applicationId, slotStart, candidateName, candidateEmail, candidateTimezone, interviewerId } = parsed.data;
  const supabase = createServiceClient();

  // Get booking link configuration
  const { data: bookingLink, error: linkError } = await supabase
    .from("booking_links")
    .select("*")
    .eq("slug", slug)
    .eq("is_active", true)
    .single();

  if (linkError || !bookingLink) {
    return NextResponse.json({ error: "Booking link not found" }, { status: 404 });
  }

  // Verify application exists and is in correct status
  const { data: application, error: appError } = await supabase
    .from("applications")
    .select("id, user_id, status")
    .eq("id", applicationId)
    .single();

  if (appError || !application) {
    return NextResponse.json({ error: "Application not found" }, { status: 404 });
  }

  if (application.status !== "invite_sent") {
    return NextResponse.json({ error: "Application is not in interview scheduling status" }, { status: 400 });
  }

  // Check for existing confirmed booking
  const { data: existingBooking } = await supabase
    .from("interview_bookings")
    .select("id")
    .eq("application_id", applicationId)
    .eq("status", "confirmed")
    .single();

  if (existingBooking) {
    return NextResponse.json({ error: "An interview is already scheduled for this application" }, { status: 409 });
  }

  // Get interviewer (either specified or via round-robin)
  let selectedInterviewerId: string | null | undefined = interviewerId;

  if (!selectedInterviewerId) {
    // Get workload data for round-robin
    const { data: workloads } = await supabase
      .from("interviewer_workload")
      .select("interviewer_id, pending_interviews, last_assigned_at");

    if (!workloads || workloads.length === 0) {
      return NextResponse.json({ error: "No interviewers available" }, { status: 503 });
    }

    // Get interviewers available at this slot
    const { data: availableInterviewers } = await supabase.from("interviewers").select("id").eq("is_active", true);

    const slots = (availableInterviewers || []).map((i) => ({
      start: parseISO(slotStart),
      end: parseISO(slotStart),
      interviewerId: i.id,
    }));

    // Filter workloads to only include valid entries
    const validWorkloads = workloads.filter(
      (w): w is { interviewer_id: string; pending_interviews: number; last_assigned_at: string | null } =>
        w.interviewer_id !== null && w.pending_interviews !== null,
    );

    selectedInterviewerId = selectInterviewer(slots, validWorkloads);

    if (!selectedInterviewerId) {
      return NextResponse.json({ error: "No interviewer available for this slot" }, { status: 503 });
    }
  }

  // Get interviewer details
  const { data: interviewer, error: interviewerError } = await supabase
    .from("interviewers")
    .select(`
      *,
      profile:profiles!user_id(name, email)
    `)
    .eq("id", selectedInterviewerId)
    .single();

  if (interviewerError || !interviewer) {
    return NextResponse.json({ error: "Interviewer not found" }, { status: 404 });
  }

  // Calculate end time
  const startsAt = parseISO(slotStart);
  const endsAt = new Date(startsAt.getTime() + bookingLink.duration_minutes * 60 * 1000);

  // Create Google Calendar event
  let googleEventId: string | undefined;
  let meetLink: string | undefined;

  if (interviewer.google_calendar_id) {
    try {
      const accessToken = await getValidGoogleAccessToken(supabase, interviewer.user_id);

      const event = await createCalendarEvent(accessToken, interviewer.google_calendar_id, {
        summary: `Interview: ${candidateName} - Waffles & House`,
        description: `Interview with ${candidateName} (${candidateEmail}) for Waffles & House membership.\n\nApplication ID: ${applicationId}`,
        start: startsAt,
        end: endsAt,
        attendeeEmail: candidateEmail,
        timeZone: "America/Los_Angeles",
      });

      googleEventId = event.eventId;
      meetLink = event.meetLink;
    } catch (error) {
      logError(error, { action: "createBooking.calendarEvent" });
      // Continue without calendar event - booking still valid
    }
  }

  // Create booking record
  const { data: booking, error: bookingError } = await supabase
    .from("interview_bookings")
    .insert({
      booking_link_id: bookingLink.id,
      application_id: applicationId,
      interviewer_id: selectedInterviewerId,
      candidate_name: candidateName,
      candidate_email: candidateEmail,
      starts_at: startsAt.toISOString(),
      ends_at: endsAt.toISOString(),
      candidate_timezone: candidateTimezone,
      google_event_id: googleEventId,
      status: "confirmed",
    })
    .select()
    .single();

  if (bookingError) {
    logError(bookingError, { action: "createBooking" });
    return NextResponse.json({ error: "Failed to create booking" }, { status: 500 });
  }

  // Update application and profile statuses together
  const { error: appUpdateError } = await supabase
    .from("applications")
    .update({
      status: "interview_scheduled",
      interview_scheduled_at: startsAt.toISOString(),
      assigned_interviewer_id: interviewer.user_id,
    })
    .eq("id", applicationId);

  if (appUpdateError) {
    logError(appUpdateError, { action: "createBooking.applicationUpdate", extra: { applicationId } });
  }

  // Fix: update profile status to match application status
  const { error: profileUpdateError } = await supabase
    .from("profiles")
    .update({ status: "interview_scheduled" })
    .eq("id", application.user_id);

  if (profileUpdateError) {
    logError(profileUpdateError, { action: "createBooking.profileUpdate", extra: { userId: application.user_id } });
  }

  // Postcondition: application and profile statuses are in sync
  if (!appUpdateError && !profileUpdateError) {
    assertApplicationProfileSync("interview_scheduled", "interview_scheduled");
  } else if (!!appUpdateError !== !!profileUpdateError) {
    // One succeeded, one failed → desync state. Log to Sentry but don't crash the booking flow.
    logError(new Error("Application/profile status desync after partial update failure"), {
      action: "createBooking.statusDesync",
      extra: {
        applicationId,
        userId: application.user_id,
        appUpdateFailed: !!appUpdateError,
        profileUpdateFailed: !!profileUpdateError,
      },
    });
  }

  // Send confirmation email to candidate
  const interviewerName = interviewer.profile?.name || "Our team";
  const candidateLocal = toZonedTime(startsAt, candidateTimezone);
  const candidateVars = {
    candidateName,
    interviewerName,
    interviewDate: format(candidateLocal, "EEEE, MMMM d, yyyy"),
    interviewTime: format(candidateLocal, "h:mm a"),
    timezone: candidateTimezone,
    meetLink: meetLink ?? "",
    duration: String(bookingLink.duration_minutes),
  };
  const candidateEmailProps = await getEmailSendProps("interview_confirmation_candidate", candidateVars, {
    defaultSubject: "Interview Confirmed - Waffles & House",
    memberId: application.user_id,
  });
  const emailResult = await sendEmail({
    to: candidateEmail,
    subject: candidateEmailProps.subject,
    react: InterviewConfirmationEmail({
      candidateName,
      interviewerName,
      startsAt,
      timezone: candidateTimezone,
      meetLink,
      duration: bookingLink.duration_minutes,
      content: candidateEmailProps.templateContent,
      baseContent: candidateEmailProps.baseContent,
    }),
    memberId: application.user_id,
    emailType: "interview_confirmation",
    templateVariables: {
      candidateName,
      interviewerName,
      startsAt: startsAt.toISOString(),
      timezone: candidateTimezone,
      meetLink: meetLink ?? "",
      duration: bookingLink.duration_minutes,
    },
  });

  if (!emailResult.success) {
    logError(emailResult.error, { action: "createBooking.confirmationEmail", extra: { candidateEmail } });
  }

  sendPush({
    userIds: [application.user_id],
    title: "Interview Confirmed",
    body: "Your Waffles & House interview has been scheduled",
    category: "interview_confirmation",
    data: { type: "interview", applicationId, bookingId: booking.id },
  }).catch(pushNoop);

  // Send notification to interviewer
  if (interviewer.profile?.email) {
    const interviewerTz = "America/Los_Angeles";
    const interviewerLocal = toZonedTime(startsAt, interviewerTz);
    const interviewerVars = {
      candidateName,
      interviewerName,
      interviewDate: format(interviewerLocal, "EEEE, MMMM d, yyyy"),
      interviewTime: format(interviewerLocal, "h:mm a"),
      timezone: interviewerTz,
      meetLink: meetLink ?? "",
      duration: String(bookingLink.duration_minutes),
    };
    const interviewerEmailProps = await getEmailSendProps("interview_confirmation_interviewer", interviewerVars, {
      defaultSubject: `New Interview Scheduled: ${candidateName}`,
      memberId: interviewer.user_id,
    });
    await sendEmail({
      to: interviewer.profile.email,
      subject: interviewerEmailProps.subject,
      react: InterviewConfirmationEmail({
        candidateName,
        interviewerName,
        startsAt,
        timezone: interviewerTz,
        meetLink,
        duration: bookingLink.duration_minutes,
        isInterviewerCopy: true,
        content: interviewerEmailProps.templateContent,
        baseContent: interviewerEmailProps.baseContent,
      }),
      memberId: interviewer.user_id,
      emailType: "interview_notification",
    });

    sendPush({
      userIds: [interviewer.user_id],
      title: "New Interview Scheduled",
      body: `Interview with ${candidateName} has been booked`,
      category: "interview_notification",
      data: { type: "interview", applicationId, bookingId: booking.id },
    }).catch(pushNoop);
  }

  return NextResponse.json(
    {
      booking: {
        id: booking.id,
        startsAt: booking.starts_at,
        endsAt: booking.ends_at,
        meetLink,
      },
    },
    { status: 201 },
  );
}
