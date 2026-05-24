import { type NextRequest, NextResponse } from "next/server";

import { getCampBranding } from "@playa-os/portal-data/config/camp";
import { assertApplicationProfileSync } from "@playa-os/portal-data/contracts";
import { createCalendarEvent } from "@playa-os/portal-data/google/calendar";
import { getValidGoogleAccessToken } from "@playa-os/portal-data/google/tokens";
import { pushNoop, sendPush } from "@playa-os/portal-data/notifications/push";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { format, parseISO } from "date-fns";
import { toZonedTime } from "date-fns-tz";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/lib/drizzle";
import {
  applications,
  bookingLinks,
  interviewBookings,
  interviewers,
  interviewerWorkload,
  profiles,
} from "@/lib/drizzle/schema/schema";
import { sendEmail } from "@/lib/email/client";
import { getEmailSendProps } from "@/lib/email/email-content";
import { InterviewConfirmationEmail } from "@/lib/email/templates/interview-confirmation";
import { selectInterviewer } from "@/lib/scheduling/slots";

const bookingSchema = z.object({
  applicationId: z.string().uuid(),
  slotStart: z.string().datetime(),
  candidateName: z.string().min(1),
  candidateEmail: z.string().email(),
  candidateTimezone: z.string(),
  interviewerId: z.string().uuid().optional(),
});

export async function POST(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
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

  // Get booking link configuration
  const bookingLink = await db.query.bookingLinks.findFirst({
    where: and(eq(bookingLinks.slug, slug), eq(bookingLinks.isActive, true)),
  });

  if (!bookingLink) {
    return NextResponse.json({ error: "Booking link not found" }, { status: 404 });
  }

  // Verify application exists and is in correct status
  const application = await db.query.applications.findFirst({
    columns: { id: true, userId: true, status: true },
    where: eq(applications.id, applicationId),
  });

  if (!application) {
    return NextResponse.json({ error: "Application not found" }, { status: 404 });
  }

  if (application.status !== "invite_sent") {
    return NextResponse.json({ error: "Application is not in interview scheduling status" }, { status: 400 });
  }

  // Check for existing confirmed booking
  const existingBooking = await db.query.interviewBookings.findFirst({
    columns: { id: true },
    where: and(eq(interviewBookings.applicationId, applicationId), eq(interviewBookings.status, "confirmed")),
  });

  if (existingBooking) {
    return NextResponse.json({ error: "An interview is already scheduled for this application" }, { status: 409 });
  }

  // Get interviewer (either specified or via round-robin)
  let selectedInterviewerId: string | null | undefined = interviewerId;

  if (!selectedInterviewerId) {
    // Get workload data for round-robin from the view
    // The view uses snake_case columns; map to what selectInterviewer expects
    const workloadRows = await db
      .select({
        interviewerId: interviewerWorkload.interviewerId,
        pendingInterviews: interviewerWorkload.pendingInterviews,
        lastAssignedAt: interviewerWorkload.lastAssignedAt,
      })
      .from(interviewerWorkload);

    if (!workloadRows || workloadRows.length === 0) {
      return NextResponse.json({ error: "No interviewers available" }, { status: 503 });
    }

    // Get interviewers available at this slot
    const availableInterviewers = await db.query.interviewers.findMany({
      columns: { id: true },
      where: eq(interviewers.isActive, true),
    });

    const slots = availableInterviewers.map((i) => ({
      start: parseISO(slotStart),
      end: parseISO(slotStart),
      interviewerId: i.id,
    }));

    // Filter workloads to only include valid entries and map to snake_case for selectInterviewer
    const validWorkloads = workloadRows
      .filter(
        (w): w is { interviewerId: string; pendingInterviews: number; lastAssignedAt: string | null } =>
          w.interviewerId !== null && w.pendingInterviews !== null,
      )
      .map((w) => ({
        interviewer_id: w.interviewerId,
        pending_interviews: w.pendingInterviews,
        last_assigned_at: w.lastAssignedAt,
      }));

    selectedInterviewerId = selectInterviewer(slots, validWorkloads);

    if (!selectedInterviewerId) {
      return NextResponse.json({ error: "No interviewer available for this slot" }, { status: 503 });
    }
  }

  // Get interviewer details with profile using explicit join to avoid `with:` recursion issue
  const interviewerRows = await db
    .select({
      id: interviewers.id,
      userId: interviewers.userId,
      googleCalendarId: interviewers.googleCalendarId,
      profileName: profiles.name,
      profileEmail: profiles.email,
    })
    .from(interviewers)
    .leftJoin(profiles, eq(interviewers.userId, profiles.id))
    .where(eq(interviewers.id, selectedInterviewerId));

  const interviewer = interviewerRows[0];

  if (!interviewer) {
    return NextResponse.json({ error: "Interviewer not found" }, { status: 404 });
  }

  // Calculate end time
  const startsAt = parseISO(slotStart);
  const endsAt = new Date(startsAt.getTime() + bookingLink.durationMinutes * 60 * 1000);

  // Create Google Calendar event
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
  const [booking] = await db
    .insert(interviewBookings)
    .values({
      bookingLinkId: bookingLink.id,
      applicationId,
      interviewerId: selectedInterviewerId,
      candidateName,
      candidateEmail,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      candidateTimezone,
      googleEventId,
      status: "confirmed",
      orgId: bookingLink.orgId,
    })
    .returning();

  if (!booking) {
    return NextResponse.json({ error: "Failed to create booking" }, { status: 500 });
  }

  // Update application and profile statuses together
  let appUpdateError: Error | null = null;
  let profileUpdateError: Error | null = null;

  try {
    await db
      .update(applications)
      .set({
        status: "interview_scheduled",
        interviewScheduledAt: startsAt.toISOString(),
        assignedInterviewerId: interviewer.userId,
      })
      .where(eq(applications.id, applicationId));
  } catch (err) {
    appUpdateError = err instanceof Error ? err : new Error(String(err));
    logError(appUpdateError, { action: "createBooking.applicationUpdate", extra: { applicationId } });
  }

  try {
    await db.update(profiles).set({ status: "interview_scheduled" }).where(eq(profiles.id, application.userId));
  } catch (err) {
    profileUpdateError = err instanceof Error ? err : new Error(String(err));
    logError(profileUpdateError, {
      action: "createBooking.profileUpdate",
      extra: { userId: application.userId },
    });
  }

  // Postcondition: application and profile statuses are in sync
  if (!appUpdateError && !profileUpdateError) {
    assertApplicationProfileSync("interview_scheduled", "interview_scheduled");
  } else if (!!appUpdateError !== !!profileUpdateError) {
    // One succeeded, one failed - desync state. Log to Sentry but don't crash the booking flow.
    logError(new Error("Application/profile status desync after partial update failure"), {
      action: "createBooking.statusDesync",
      extra: {
        applicationId,
        userId: application.userId,
        appUpdateFailed: !!appUpdateError,
        profileUpdateFailed: !!profileUpdateError,
      },
    });
  }

  // Send confirmation email to candidate
  const interviewerName = interviewer.profileName || "Our team";
  const candidateLocal = toZonedTime(startsAt, candidateTimezone);
  const candidateVars = {
    candidateName,
    interviewerName,
    interviewDate: format(candidateLocal, "EEEE, MMMM d, yyyy"),
    interviewTime: format(candidateLocal, "h:mm a"),
    timezone: candidateTimezone,
    meetLink: meetLink ?? "",
    duration: String(bookingLink.durationMinutes),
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
      duration: bookingLink.durationMinutes,
      content: candidateEmailProps.templateContent,
      baseContent: candidateEmailProps.baseContent,
    }),
    memberId: application.userId,
    emailType: "interview_confirmation",
    orgId: bookingLink.orgId,
  });

  if (!emailResult.success) {
    logError(emailResult.error, { action: "createBooking.confirmationEmail", extra: { candidateEmail } });
  }

  sendPush({
    userIds: [application.userId],
    title: "Interview Confirmed",
    body: `Your ${getCampBranding().name} interview has been scheduled`,
    category: "interview_confirmation",
    data: { type: "interview", applicationId, bookingId: booking.id },
  }).catch(pushNoop);

  // Send notification to interviewer
  if (interviewer.profileEmail) {
    const interviewerTz = "America/Los_Angeles";
    const interviewerLocal = toZonedTime(startsAt, interviewerTz);
    const interviewerVars = {
      candidateName,
      interviewerName,
      interviewDate: format(interviewerLocal, "EEEE, MMMM d, yyyy"),
      interviewTime: format(interviewerLocal, "h:mm a"),
      timezone: interviewerTz,
      meetLink: meetLink ?? "",
      duration: String(bookingLink.durationMinutes),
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
        timezone: interviewerTz,
        meetLink,
        duration: bookingLink.durationMinutes,
        isInterviewerCopy: true,
        content: interviewerEmailProps.templateContent,
        baseContent: interviewerEmailProps.baseContent,
      }),
      memberId: interviewer.userId,
      emailType: "interview_notification",
      orgId: bookingLink.orgId,
    });

    sendPush({
      userIds: [interviewer.userId],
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
        startsAt: booking.startsAt,
        endsAt: booking.endsAt,
        meetLink,
      },
    },
    { status: 201 },
  );
}
