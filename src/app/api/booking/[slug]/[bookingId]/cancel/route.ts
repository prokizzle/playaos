import { type NextRequest, NextResponse } from "next/server";

import { getCampBranding } from "@playa-os/portal-data/config/camp";
import {
  assertBookingIsConfirmed,
  type InterviewBookingStatus,
} from "@playa-os/portal-data/contracts/interview-booking";
import { cancelCalendarEvent } from "@playa-os/portal-data/google/calendar";
import { getValidGoogleAccessToken } from "@playa-os/portal-data/google/tokens";
import { pushNoop, sendPush } from "@playa-os/portal-data/notifications/push";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { format } from "date-fns";
import { toZonedTime } from "date-fns-tz";
import { eq } from "drizzle-orm";

import { getAppUrl } from "@/lib/app-url";
import { db } from "@/lib/drizzle";
import { applications, interviewBookings, interviewers, profiles } from "@/lib/drizzle/schema/schema";
import { sendEmail } from "@/lib/email/client";
import { getEmailSendProps } from "@/lib/email/email-content";
import { InterviewCancellationEmail } from "@/lib/email/templates/interview-cancellation";

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ slug: string; bookingId: string }> },
) {
  const { bookingId } = await params;

  // Get the booking - use explicit query without `with:` to avoid recursion issue
  const bookingRow = await db.query.interviewBookings.findFirst({
    where: eq(interviewBookings.id, bookingId),
  });

  if (!bookingRow) {
    return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  }

  try {
    assertBookingIsConfirmed(bookingRow.status as InterviewBookingStatus);
  } catch {
    return NextResponse.json({ error: "Booking is not confirmed" }, { status: 400 });
  }

  // Get interviewer data
  const interviewer = bookingRow.interviewerId
    ? await db.query.interviewers.findFirst({
        columns: { id: true, userId: true, googleCalendarId: true },
        where: eq(interviewers.id, bookingRow.interviewerId),
      })
    : null;

  // Get application data
  const application = bookingRow.applicationId
    ? await db.query.applications.findFirst({
        columns: { id: true, userId: true },
        where: eq(applications.id, bookingRow.applicationId),
      })
    : null;

  // Get interviewer profile for email
  const interviewerProfile = interviewer?.userId
    ? await db.query.profiles.findFirst({
        columns: { name: true, email: true },
        where: eq(profiles.id, interviewer.userId),
      })
    : null;

  // Cancel Google Calendar event
  if (bookingRow.googleEventId && interviewer?.googleCalendarId && interviewer?.userId) {
    try {
      const accessToken = await getValidGoogleAccessToken(interviewer.userId);

      await cancelCalendarEvent(accessToken, interviewer.googleCalendarId, bookingRow.googleEventId);
    } catch (error) {
      logError(error, { action: "cancelBooking.calendarEvent" });
      // Continue - booking cancellation should still proceed
    }
  }

  // Update booking status
  await db
    .update(interviewBookings)
    .set({
      status: "cancelled",
      cancelledAt: new Date().toISOString(),
      cancelledBy: "candidate",
    })
    .where(eq(interviewBookings.id, bookingId));

  // Update application status back to invite_sent
  if (application?.id) {
    try {
      await db
        .update(applications)
        .set({
          status: "invite_sent",
          interviewScheduledAt: null,
        })
        .where(eq(applications.id, application.id));
    } catch (appRevertError) {
      logError(appRevertError, {
        action: "cancelBooking.applicationRevert",
        extra: { applicationId: application.id },
      });
    }
  }

  // Send cancellation email to candidate
  const wasAtDate = bookingRow.startsAt;
  const candidateTz = bookingRow.candidateTimezone ?? "America/Los_Angeles";
  const rebookUrl = `${getAppUrl()}/book/interview?applicationId=${bookingRow.applicationId}`;
  const candidateCancellationVars = {
    candidateName: bookingRow.candidateName,
    wasAtDate: format(toZonedTime(new Date(wasAtDate), candidateTz), "EEEE, MMMM d 'at' h:mm a"),
    rebookUrl,
  };
  const candidateCancelProps = await getEmailSendProps("interview_cancellation_candidate", candidateCancellationVars, {
    defaultSubject: `Interview Cancelled - ${getCampBranding().name}`,
  });
  const emailResult = await sendEmail({
    to: bookingRow.candidateEmail,
    subject: candidateCancelProps.subject,
    react: InterviewCancellationEmail({
      candidateName: bookingRow.candidateName,
      wasAt: new Date(wasAtDate),
      timezone: candidateTz,
      rebookUrl,
      content: candidateCancelProps.templateContent,
      baseContent: candidateCancelProps.baseContent,
    }),
    memberId: application?.userId,
    emailType: "interview_cancellation",
    orgId: bookingRow.orgId,
  });

  if (!emailResult.success) {
    logError(emailResult.error, {
      action: "cancelBooking.cancellationEmail",
      extra: { candidateEmail: bookingRow.candidateEmail },
    });
  }

  if (application?.userId) {
    sendPush({
      userIds: [application.userId],
      title: "Interview Cancelled",
      body: `Your ${getCampBranding().name} interview has been cancelled`,
      category: "interview_cancellation",
      data: { type: "interview", applicationId: bookingRow.applicationId, bookingId },
    }).catch(pushNoop);
  }

  // Notify interviewer
  if (interviewerProfile?.email) {
    const interviewerTz = "America/Los_Angeles";
    const interviewerCancellationVars = {
      candidateName: bookingRow.candidateName,
      wasAtDate: format(toZonedTime(new Date(wasAtDate), interviewerTz), "EEEE, MMMM d 'at' h:mm a"),
      rebookUrl: "",
    };
    const interviewerCancelProps = await getEmailSendProps(
      "interview_cancellation_interviewer",
      interviewerCancellationVars,
      { defaultSubject: `Interview Cancelled: ${bookingRow.candidateName}` },
    );
    await sendEmail({
      to: interviewerProfile.email,
      subject: interviewerCancelProps.subject,
      react: InterviewCancellationEmail({
        candidateName: bookingRow.candidateName,
        wasAt: new Date(wasAtDate),
        timezone: interviewerTz,
        isInterviewerCopy: true,
        content: interviewerCancelProps.templateContent,
        baseContent: interviewerCancelProps.baseContent,
      }),
      memberId: interviewer?.userId,
      emailType: "interview_cancellation_notification",
      orgId: bookingRow.orgId,
    });

    if (interviewer?.userId) {
      sendPush({
        userIds: [interviewer.userId],
        title: "Interview Cancelled",
        body: `Interview with ${bookingRow.candidateName} was cancelled`,
        category: "interview_cancellation_notification",
        data: { type: "interview", applicationId: bookingRow.applicationId, bookingId },
      }).catch(pushNoop);
    }
  }

  return NextResponse.json({ success: true });
}
