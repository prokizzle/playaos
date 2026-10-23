import { type NextRequest, NextResponse } from "next/server";

import { format } from "date-fns";
import { toZonedTime } from "date-fns-tz";

import { getAppUrl } from "@/lib/app-url";
import { assertBookingIsConfirmed, type InterviewBookingStatus } from "@/lib/contracts/interview-booking";
import { sendEmail } from "@/lib/email/client";
import { InterviewCancellationEmail } from "@/lib/email/templates/interview-cancellation";
import { logError } from "@/lib/errors/logger";
import { cancelCalendarEvent } from "@/lib/google/calendar";
import { getValidGoogleAccessToken } from "@/lib/google/tokens";
import { pushNoop, sendPush } from "@/lib/notifications/push";
import { resolveBackend } from "@/lib/playaos/flag";
import { getEmailSendProps } from "@/lib/storyblok/email-content";
import { createServiceClient } from "@/lib/supabase/server";

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ slug: string; bookingId: string }> },
) {
  if (resolveBackend("applications") === "playaos") {
    return NextResponse.json(
      { error: "This booking link has been replaced. Please request a new interview invitation." },
      { status: 410 },
    );
  }
  const { bookingId } = await params;
  const supabase = createServiceClient();

  // Get the booking with all related data
  const { data: booking, error: bookingError } = await supabase
    .from("interview_bookings")
    .select(`
      *,
      interviewer:interviewers!interviewer_id(
        id,
        user_id,
        google_calendar_id
      ),
      application:applications!application_id(
        id,
        user_id
      )
    `)
    .eq("id", bookingId)
    .single();

  if (bookingError || !booking) {
    return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  }

  try {
    assertBookingIsConfirmed(booking.status as InterviewBookingStatus);
  } catch {
    return NextResponse.json({ error: "Booking is not confirmed" }, { status: 400 });
  }

  // Get interviewer profile for email
  const { data: interviewerProfile } = await supabase
    .from("profiles")
    .select("name, email")
    .eq("id", booking.interviewer?.user_id)
    .single();

  // Cancel Google Calendar event
  if (booking.google_event_id && booking.interviewer?.google_calendar_id && booking.interviewer?.user_id) {
    try {
      const accessToken = await getValidGoogleAccessToken(supabase, booking.interviewer.user_id);

      await cancelCalendarEvent(accessToken, booking.interviewer.google_calendar_id, booking.google_event_id);
    } catch (error) {
      logError(error, { action: "cancelBooking.calendarEvent" });
      // Continue - booking cancellation should still proceed
    }
  }

  // Update booking status
  const { error: updateError } = await supabase
    .from("interview_bookings")
    .update({
      status: "cancelled",
      cancelled_at: new Date().toISOString(),
      cancelled_by: "candidate",
    })
    .eq("id", bookingId);

  if (updateError) {
    return NextResponse.json({ error: "Failed to cancel booking" }, { status: 500 });
  }

  // Update application status back to invite_sent
  if (booking.application?.id) {
    const { error: appRevertError } = await supabase
      .from("applications")
      .update({
        status: "invite_sent",
        interview_scheduled_at: null,
      })
      .eq("id", booking.application.id);

    if (appRevertError) {
      logError(appRevertError, {
        action: "cancelBooking.applicationRevert",
        extra: { applicationId: booking.application.id },
      });
    }
  }

  // Send cancellation email to candidate
  const wasAtDate = booking.starts_at;
  const candidateTz = booking.candidate_timezone ?? "America/Los_Angeles";
  const rebookUrl = `${getAppUrl()}/book/interview?applicationId=${booking.application_id}`;
  const candidateCancellationVars = {
    candidateName: booking.candidate_name,
    wasAtDate: format(toZonedTime(new Date(wasAtDate), candidateTz), "EEEE, MMMM d 'at' h:mm a"),
    rebookUrl,
  };
  const candidateCancelProps = await getEmailSendProps("interview_cancellation_candidate", candidateCancellationVars, {
    defaultSubject: "Interview Cancelled - Waffles & House",
    memberId: booking.application?.user_id,
  });
  const emailResult = await sendEmail({
    to: booking.candidate_email,
    subject: candidateCancelProps.subject,
    react: InterviewCancellationEmail({
      candidateName: booking.candidate_name,
      wasAt: new Date(wasAtDate),
      timezone: candidateTz,
      rebookUrl,
      content: candidateCancelProps.templateContent,
      baseContent: candidateCancelProps.baseContent,
    }),
    memberId: booking.application?.user_id,
    emailType: "interview_cancellation",
    templateVariables: {
      candidateName: booking.candidate_name,
      wasAt: wasAtDate,
      timezone: candidateTz,
      rebookUrl,
    },
  });

  if (!emailResult.success) {
    logError(emailResult.error, {
      action: "cancelBooking.cancellationEmail",
      extra: { candidateEmail: booking.candidate_email },
    });
  }

  if (booking.application?.user_id) {
    sendPush({
      userIds: [booking.application.user_id],
      title: "Interview Cancelled",
      body: "Your Waffles & House interview has been cancelled",
      category: "interview_cancellation",
      data: { type: "interview", applicationId: booking.application_id, bookingId },
    }).catch(pushNoop);
  }

  // Notify interviewer
  if (interviewerProfile?.email) {
    const interviewerTz = "America/Los_Angeles";
    const interviewerCancellationVars = {
      candidateName: booking.candidate_name,
      wasAtDate: format(toZonedTime(new Date(wasAtDate), interviewerTz), "EEEE, MMMM d 'at' h:mm a"),
      rebookUrl: "",
    };
    const interviewerCancelProps = await getEmailSendProps(
      "interview_cancellation_interviewer",
      interviewerCancellationVars,
      { defaultSubject: `Interview Cancelled: ${booking.candidate_name}`, memberId: booking.interviewer?.user_id },
    );
    await sendEmail({
      to: interviewerProfile.email,
      subject: interviewerCancelProps.subject,
      react: InterviewCancellationEmail({
        candidateName: booking.candidate_name,
        wasAt: new Date(wasAtDate),
        timezone: interviewerTz,
        isInterviewerCopy: true,
        content: interviewerCancelProps.templateContent,
        baseContent: interviewerCancelProps.baseContent,
      }),
      memberId: booking.interviewer?.user_id,
      emailType: "interview_cancellation_notification",
    });

    if (booking.interviewer?.user_id) {
      sendPush({
        userIds: [booking.interviewer.user_id],
        title: "Interview Cancelled",
        body: `Interview with ${booking.candidate_name} was cancelled`,
        category: "interview_cancellation_notification",
        data: { type: "interview", applicationId: booking.application_id, bookingId },
      }).catch(pushNoop);
    }
  }

  return NextResponse.json({ success: true });
}
