import { getCampBranding } from "@playa-os/portal-data/config/camp";
import { assertApplicationProfileSync } from "@playa-os/portal-data/contracts";
import { cancelCalendarEvent, createCalendarEvent } from "@playa-os/portal-data/google/calendar";
import { getValidGoogleAccessToken } from "@playa-os/portal-data/google/tokens";
import { pushNoop, sendPush } from "@playa-os/portal-data/notifications/push";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { format } from "date-fns";
import { toZonedTime } from "date-fns-tz";
import { and, eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { applications, interviewBookings, interviewers, profiles } from "@/lib/drizzle/schema/schema";
import { sendEmail } from "@/lib/email/client";
import { getEmailSendProps } from "@/lib/email/email-content";
import { InterviewConfirmationEmail } from "@/lib/email/templates/interview-confirmation";

export interface CreateInterviewBookingInput {
  applicationId: string;
  orgId: string;
  bookingLinkId: string;
  interviewerId: string;
  candidateName: string;
  candidateEmail: string;
  candidateTimezone: string;
  startsAt: Date;
  endsAt: Date;
}

export interface CreateInterviewBookingSuccess {
  bookingId: string;
  startsAt: string;
  endsAt: string;
  meetLink?: string;
  googleEventId?: string;
}

export type CreateInterviewBookingResult =
  | { success: true; data: CreateInterviewBookingSuccess }
  | { success: false; error: string; status: number };

const DEFAULT_INTERVIEWER_TIMEZONE = "America/Los_Angeles";

/**
 * Shared core for creating an interview booking. Used by both the
 * applicant self-book flow (`POST /api/booking/[slug]`) and the admin
 * manual-schedule action (`scheduleInterviewManually` in PLA-224).
 *
 * Responsibilities:
 * - Look up the interviewer (with profile) and validate it belongs to org
 * - Optionally create a Google Calendar event (when interviewer has googleCalendarId)
 * - Insert the `interview_bookings` row
 * - Update application + profile statuses to `interview_scheduled`
 * - Send confirmation emails to applicant + interviewer
 * - Send push notifications to both
 *
 * Pre-conditions the caller must verify:
 * - Application exists and is in a status that allows scheduling
 * - No conflicting confirmed booking already exists (or caller has cancelled it first)
 * - Interviewer exists, is active, and belongs to the org
 * - Booking link exists and belongs to the org
 */
export async function createInterviewBooking(
  input: CreateInterviewBookingInput,
): Promise<CreateInterviewBookingResult> {
  const {
    applicationId,
    orgId,
    bookingLinkId,
    interviewerId,
    candidateName,
    candidateEmail,
    candidateTimezone,
    startsAt,
    endsAt,
  } = input;

  const durationMinutes = Math.max(1, Math.round((endsAt.getTime() - startsAt.getTime()) / 60_000));

  const interviewerRows = await db
    .select({
      id: interviewers.id,
      userId: interviewers.userId,
      googleCalendarId: interviewers.googleCalendarId,
      profileName: profiles.name,
      profileEmail: profiles.email,
    })
    .from(interviewers)
    .leftJoin(profiles, and(eq(interviewers.userId, profiles.id), eq(profiles.orgId, orgId)))
    .where(and(eq(interviewers.id, interviewerId), eq(interviewers.orgId, orgId)));

  const interviewer = interviewerRows[0];
  if (!interviewer) {
    return { success: false, error: "Interviewer not found", status: 404 };
  }

  const application = await db.query.applications.findFirst({
    columns: { id: true, userId: true },
    where: and(eq(applications.id, applicationId), eq(applications.orgId, orgId)),
  });

  if (!application) {
    return { success: false, error: "Application not found", status: 404 };
  }

  let googleEventId: string | undefined;
  let meetLink: string | undefined;

  if (interviewer.googleCalendarId) {
    try {
      const accessToken = await getValidGoogleAccessToken(interviewer.userId);
      const event = await createCalendarEvent(accessToken, interviewer.googleCalendarId, {
        summary: `Interview: ${candidateName} - ${getCampBranding().name}`,
        description: `Interview with ${candidateName} (${candidateEmail}) for ${getCampBranding().name} membership.\n\nApplication ID: ${applicationId}`,
        start: startsAt,
        end: endsAt,
        attendeeEmail: candidateEmail,
        timeZone: DEFAULT_INTERVIEWER_TIMEZONE,
      });
      googleEventId = event.eventId;
      meetLink = event.meetLink;
    } catch (error) {
      logError(error, { action: "createInterviewBooking.calendarEvent", extra: { applicationId } });
      // Continue without a calendar event — booking is still valid.
    }
  }

  const [booking] = await db
    .insert(interviewBookings)
    .values({
      bookingLinkId,
      applicationId,
      interviewerId: interviewer.id,
      candidateName,
      candidateEmail,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      candidateTimezone,
      googleEventId,
      status: "confirmed",
      orgId,
    })
    .returning();

  if (!booking) {
    return { success: false, error: "Failed to create booking", status: 500 };
  }

  let appUpdateError: Error | null = null;
  let profileUpdateError: Error | null = null;

  try {
    await db
      .update(applications)
      .set({
        status: "interview_scheduled",
        interviewScheduledAt: startsAt.toISOString(),
        assignedInterviewerId: interviewer.id,
      })
      .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));
  } catch (err) {
    appUpdateError = err instanceof Error ? err : new Error(String(err));
    logError(appUpdateError, { action: "createInterviewBooking.applicationUpdate", extra: { applicationId } });
  }

  try {
    await db
      .update(profiles)
      .set({ status: "interview_scheduled" })
      .where(and(eq(profiles.id, application.userId), eq(profiles.orgId, orgId)));
  } catch (err) {
    profileUpdateError = err instanceof Error ? err : new Error(String(err));
    logError(profileUpdateError, {
      action: "createInterviewBooking.profileUpdate",
      extra: { userId: application.userId },
    });
  }

  if (!appUpdateError && !profileUpdateError) {
    assertApplicationProfileSync("interview_scheduled", "interview_scheduled");
  } else if (!!appUpdateError !== !!profileUpdateError) {
    logError(new Error("Application/profile status desync after partial update failure"), {
      action: "createInterviewBooking.statusDesync",
      extra: {
        applicationId,
        userId: application.userId,
        appUpdateFailed: !!appUpdateError,
        profileUpdateFailed: !!profileUpdateError,
      },
    });
  }

  const interviewerName = interviewer.profileName || "Our team";
  const candidateLocal = toZonedTime(startsAt, candidateTimezone);
  const candidateVars = {
    candidateName,
    interviewerName,
    interviewDate: format(candidateLocal, "EEEE, MMMM d, yyyy"),
    interviewTime: format(candidateLocal, "h:mm a"),
    timezone: candidateTimezone,
    meetLink: meetLink ?? "",
    duration: String(durationMinutes),
  };
  const candidateEmailProps = await getEmailSendProps("interview_confirmation_candidate", candidateVars, {
    defaultSubject: `Interview Confirmed - ${getCampBranding().name}`,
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
      duration: durationMinutes,
      content: candidateEmailProps.templateContent,
      baseContent: candidateEmailProps.baseContent,
    }),
    memberId: application.userId,
    emailType: "interview_confirmation",
    orgId,
  });

  if (!emailResult.success) {
    logError(emailResult.error, { action: "createInterviewBooking.confirmationEmail", extra: { candidateEmail } });
  }

  sendPush({
    userIds: [application.userId],
    title: "Interview Confirmed",
    body: `Your ${getCampBranding().name} interview has been scheduled`,
    category: "interview_confirmation",
    data: { type: "interview", applicationId, bookingId: booking.id },
  }).catch(pushNoop);

  if (interviewer.profileEmail) {
    const interviewerLocal = toZonedTime(startsAt, DEFAULT_INTERVIEWER_TIMEZONE);
    const interviewerVars = {
      candidateName,
      interviewerName,
      interviewDate: format(interviewerLocal, "EEEE, MMMM d, yyyy"),
      interviewTime: format(interviewerLocal, "h:mm a"),
      timezone: DEFAULT_INTERVIEWER_TIMEZONE,
      meetLink: meetLink ?? "",
      duration: String(durationMinutes),
    };
    const interviewerEmailProps = await getEmailSendProps("interview_confirmation_interviewer", interviewerVars, {
      defaultSubject: `New Interview Scheduled: ${candidateName}`,
    });
    await sendEmail({
      to: interviewer.profileEmail,
      subject: interviewerEmailProps.subject,
      react: InterviewConfirmationEmail({
        candidateName,
        interviewerName,
        startsAt,
        timezone: DEFAULT_INTERVIEWER_TIMEZONE,
        meetLink,
        duration: durationMinutes,
        isInterviewerCopy: true,
        content: interviewerEmailProps.templateContent,
        baseContent: interviewerEmailProps.baseContent,
      }),
      memberId: interviewer.userId,
      emailType: "interview_notification",
      orgId,
    });
  }

  // Push fires regardless of email — interviewer.userId is always present
  // (interviewers.userId is NOT NULL); only the email is gated on a profile
  // email being resolvable.
  sendPush({
    userIds: [interviewer.userId],
    title: "New Interview Scheduled",
    body: `Interview with ${candidateName} has been booked`,
    category: "interview_notification",
    data: { type: "interview", applicationId, bookingId: booking.id },
  }).catch(pushNoop);

  return {
    success: true,
    data: {
      bookingId: booking.id,
      startsAt: booking.startsAt,
      endsAt: booking.endsAt,
      meetLink,
      googleEventId,
    },
  };
}

/**
 * Cancel a confirmed booking — used by the manual reschedule path
 * (admin schedules a new time when a booking already exists).
 * Cancels the booking row + the linked Google Calendar event (best-effort).
 */
export async function cancelInterviewBooking(args: {
  bookingId: string;
  orgId: string;
  cancelledBy: string;
  reason?: string;
}): Promise<{ success: true } | { success: false; error: string }> {
  const { bookingId, orgId, cancelledBy, reason } = args;

  const booking = await db.query.interviewBookings.findFirst({
    columns: { id: true, interviewerId: true, googleEventId: true, status: true },
    where: and(eq(interviewBookings.id, bookingId), eq(interviewBookings.orgId, orgId)),
  });

  if (!booking) {
    return { success: false, error: "Booking not found" };
  }

  if (booking.status !== "confirmed") {
    return { success: true };
  }

  if (booking.googleEventId) {
    try {
      const interviewer = await db.query.interviewers.findFirst({
        columns: { userId: true, googleCalendarId: true },
        where: and(eq(interviewers.id, booking.interviewerId), eq(interviewers.orgId, orgId)),
      });
      if (interviewer?.googleCalendarId) {
        const accessToken = await getValidGoogleAccessToken(interviewer.userId);
        await cancelCalendarEvent(accessToken, interviewer.googleCalendarId, booking.googleEventId);
      }
    } catch (error) {
      logError(error, { action: "cancelInterviewBooking.calendarEvent", extra: { bookingId } });
      // Continue — cancellation of the DB row is still valid.
    }
  }

  await db
    .update(interviewBookings)
    .set({
      status: "cancelled",
      cancelledAt: new Date().toISOString(),
      cancelledBy,
      cancellationReason: reason ?? "Rescheduled",
    })
    .where(and(eq(interviewBookings.id, bookingId), eq(interviewBookings.orgId, orgId)));

  return { success: true };
}
