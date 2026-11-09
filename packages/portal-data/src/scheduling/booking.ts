import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { applications, interviewBookings, interviewers, profiles } from "@playa-os/db/schema";
import { NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { format } from "date-fns";
import { toZonedTime } from "date-fns-tz";
import { and, eq, gt, lt, sql } from "drizzle-orm";

import { lockApplicationProfiles } from "../applications/profile-write-lock";
import { getOrgName } from "../config/org-branding";
import { assertApplicationProfileSync } from "../contracts/application-profile-sync";
import { sendEmail } from "../email/client";
import { getEmailSendProps } from "../email/email-content";
import { InterviewConfirmationEmail } from "../email/templates/interview-confirmation";
import { cancelCalendarEvent, createCalendarEvent } from "../google/calendar";
import { getValidGoogleAccessToken } from "../google/tokens";
import { pushNoop, sendPush } from "../notifications/push";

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
  validateAvailability?: (tx: Tx) => Promise<boolean>;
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

  const interviewerRows = await dbAdmin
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

  const application = await dbAdmin.query.applications.findFirst({
    columns: { id: true, userId: true },
    where: and(eq(applications.id, applicationId), eq(applications.orgId, orgId)),
  });

  if (!application) {
    return { success: false, error: "Application not found", status: 404 };
  }

  // The org's own name for the calendar event, emails and push. The env-based branding helper
  // reads a process-wide value — one name for every tenant, and the literal "Camp" in
  // production (PLA-1048).
  const campName = await getOrgName(orgId);
  const startsAtIso = startsAt.toISOString();
  const endsAtIso = endsAt.toISOString();
  let booking: typeof interviewBookings.$inferSelect;
  try {
    const result = await dbAdmin.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${orgId}:${interviewer.id}`}))`);
      // Lock order after the slot lock (context/knowledge/patterns/event-row-lock-order.md): org, the
      // applicant's and the interviewer's profiles in id order, then the application. The booking
      // updates the applicant's profile and points `assigned_interviewer_id` at the interviewer's, so
      // taking the application first deadlocked with a transition holding those profiles (40P01).
      // Archived-event refusal for bookings is PR3b (playa-0i3qp.11.2.39), so no event check here.
      const locked = await lockApplicationProfiles(tx, orgId, applicationId, [
        application.userId,
        interviewer.userId,
      ]).catch((error: unknown) => {
        if (error instanceof NotFoundError) return null;
        throw error;
      });
      // The applicant was read unlocked above: if it changed, the wrong profile is locked.
      if (!locked || locked.userId !== application.userId) return { conflict: true as const };
      const [lockedApplication] = await tx
        .select({ status: applications.status })
        .from(applications)
        .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));
      if (!lockedApplication || (input.validateAvailability && lockedApplication.status !== "invite_sent"))
        return { conflict: true as const };
      const existingApplicationBooking = await tx.query.interviewBookings.findFirst({
        where: and(
          eq(interviewBookings.orgId, orgId),
          eq(interviewBookings.applicationId, applicationId),
          eq(interviewBookings.status, "confirmed"),
        ),
      });
      if (existingApplicationBooking || (input.validateAvailability && !(await input.validateAvailability(tx))))
        return { conflict: true as const };

      const existingBooking = await tx.query.interviewBookings.findFirst({
        columns: { id: true },
        where: and(
          eq(interviewBookings.orgId, orgId),
          eq(interviewBookings.interviewerId, interviewer.id),
          eq(interviewBookings.status, "confirmed"),
          lt(interviewBookings.startsAt, endsAtIso),
          gt(interviewBookings.endsAt, startsAtIso),
        ),
      });

      if (existingBooking) return { conflict: true as const };

      const [createdBooking] = await tx
        .insert(interviewBookings)
        .values({
          bookingLinkId,
          applicationId,
          interviewerId: interviewer.id,
          candidateName,
          candidateEmail,
          startsAt: startsAtIso,
          endsAt: endsAtIso,
          candidateTimezone,
          status: "confirmed",
          orgId,
        })
        .returning();

      if (!createdBooking) throw new Error("Failed to create booking");

      await tx
        .update(applications)
        .set({
          status: "interview_scheduled",
          interviewScheduledAt: startsAtIso,
          // applications_assigned_interviewer_id_fkey references profiles.id, not
          // interviewers.id — interviewer.userId is the FK back to that profile
          // (PLA-479: interviewer.id here would violate the FK constraint).
          assignedInterviewerId: interviewer.userId,
        })
        .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));

      await tx
        .update(profiles)
        .set({ status: "interview_scheduled" })
        .where(and(eq(profiles.id, application.userId), eq(profiles.orgId, orgId)));

      return { conflict: false as const, booking: createdBooking };
    });

    if (result.conflict) {
      return { success: false, error: "Vibe check slot is no longer available", status: 409 };
    }

    booking = result.booking;
    assertApplicationProfileSync("interview_scheduled", "interview_scheduled");
  } catch (error) {
    logError(error, {
      action: "createInterviewBooking.transaction",
      extra: {
        applicationId,
        userId: application.userId,
      },
    });
    return { success: false, error: "Failed to create booking", status: 500 };
  }

  let googleEventId: string | undefined;
  let meetLink: string | undefined;

  if (interviewer.googleCalendarId) {
    try {
      const accessToken = await getValidGoogleAccessToken(interviewer.userId);
      const event = await createCalendarEvent(accessToken, interviewer.googleCalendarId, {
        summary: `Vibe Check: ${candidateName} - ${campName}`,
        description: `Vibe check with ${candidateName} (${candidateEmail}) for ${campName} membership.\n\nApplication ID: ${applicationId}`,
        start: startsAt,
        end: endsAt,
        attendeeEmail: candidateEmail,
        timeZone: DEFAULT_INTERVIEWER_TIMEZONE,
      });
      googleEventId = event.googleEventId;
      meetLink = event.meetLink;

      await dbAdmin
        .update(interviewBookings)
        .set({ googleEventId })
        .where(and(eq(interviewBookings.id, booking.id), eq(interviewBookings.orgId, orgId)));
    } catch (error) {
      logError(error, { action: "createInterviewBooking.calendarEvent", extra: { applicationId } });
      // Continue without a calendar event — booking is still valid.
    }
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
    defaultSubject: `Vibe Check Confirmed - ${campName}`,
    orgId,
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
      campName,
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
    orgId,
    title: "Vibe Check Confirmed",
    body: `Your ${campName} vibe check has been scheduled`,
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
      orgId,
      defaultSubject: `New Vibe Check Scheduled: ${candidateName}`,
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
    orgId,
    title: "New Vibe Check Scheduled",
    body: `Vibe check with ${candidateName} has been booked`,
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

  const booking = await dbAdmin.query.interviewBookings.findFirst({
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
      const interviewer = await dbAdmin.query.interviewers.findFirst({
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

  await dbAdmin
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
