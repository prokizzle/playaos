import type { DbSchema } from "@playa-os/db/client";
import { dbAdmin } from "@playa-os/db/client";
import {
  applications,
  availabilityOverrides,
  bookingLinks,
  interviewBookings,
  interviewerAvailability,
  interviewers,
  organizations,
  profiles,
} from "@playa-os/db/schema";
import { EventReadOnlyError, NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { orgOrigin } from "@playa-os/shared";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { z } from "zod";

import { lockApplicationProfiles } from "../applications/profile-write-lock";
import { sendEmail } from "../email/client";
import { getEmailSendProps } from "../email/email-content";
import { InterviewCancellationEmail } from "../email/templates/interview-cancellation";
import { type BusySlot, cancelCalendarEvent, getFreeBusy } from "../google/calendar";
import { getValidGoogleAccessToken } from "../google/tokens";
import { createInterviewBooking } from "./booking";
import { generateSlots } from "./public-slot-engine";
import { resolveToken } from "./tokens";

type Db = PostgresJsDatabase<DbSchema>;
export class PublicBookingError extends Error {
  constructor(
    public status: 400 | 404 | 409 | 503,
    message: string,
  ) {
    super(message);
  }
}
export const publicBookingInputSchema = z
  .object({
    slotStart: z.string().datetime(),
    interviewerId: z.string().uuid(),
    candidateTimezone: z
      .string()
      .max(100)
      .refine((value) => {
        try {
          new Intl.DateTimeFormat("en", { timeZone: value });
          return true;
        } catch {
          return false;
        }
      }, "Invalid timezone"),
  })
  .strict();

async function context(token: string, orgId?: string, db: Db = dbAdmin) {
  const capability = await resolveToken(db, token);
  if (!capability || (orgId && capability.orgId !== orgId))
    throw new PublicBookingError(404, "Booking link not found or expired");
  const scope = capability.orgId;
  const [link, application] = await Promise.all([
    db.query.bookingLinks.findFirst({
      where: and(
        eq(bookingLinks.id, capability.bookingLinkId),
        eq(bookingLinks.orgId, scope),
        eq(bookingLinks.isActive, true),
      ),
    }),
    db.query.applications.findFirst({
      where: and(eq(applications.id, capability.applicationId), eq(applications.orgId, scope)),
    }),
  ]);
  if (!link || !application || !["invite_sent", "interview_scheduled"].includes(application.status ?? ""))
    throw new PublicBookingError(404, "Booking link is inactive");
  const profile = await db.query.profiles.findFirst({
    where: and(eq(profiles.id, application.userId), eq(profiles.orgId, scope)),
  });
  if (!profile?.email) throw new PublicBookingError(404, "Applicant not found");
  return { capability, link, application, profile, orgId: scope };
}
export async function getPublicBooking(token: string, orgId?: string) {
  const ctx = await context(token, orgId);
  const booking = await dbAdmin.query.interviewBookings.findFirst({
    where: and(
      eq(interviewBookings.orgId, ctx.orgId),
      eq(interviewBookings.applicationId, ctx.application.id),
      eq(interviewBookings.status, "confirmed"),
    ),
  });
  return {
    title: ctx.link.title,
    description: ctx.link.description,
    durationMinutes: ctx.link.durationMinutes,
    candidateName: ctx.profile.name ?? "Applicant",
    candidateEmail: ctx.profile.email ?? "",
    booking: booking
      ? { id: booking.id, startsAt: booking.startsAt, endsAt: booking.endsAt, timezone: booking.candidateTimezone }
      : null,
  };
}

async function fetchBusy(person: { userId: string; googleCalendarId: string }, maxDaysAhead: number, now: Date) {
  return getFreeBusy(
    await getValidGoogleAccessToken(person.userId),
    person.googleCalendarId,
    now,
    new Date(now.getTime() + maxDaysAhead * 86400000),
  );
}

/**
 * `prefetchedBusy` lets a caller holding row locks skip the Google round trip: busy data is
 * fetched before the transaction opens and only the database-backed inputs are re-read under
 * the lock. An interviewer missing from the map yields no slots (fail closed).
 */
async function slotsForContext(
  ctx: Awaited<ReturnType<typeof context>>,
  db: Db = dbAdmin,
  prefetchedBusy?: Map<string, BusySlot[]>,
) {
  const scope = ctx.orgId;
  const [people, patterns, overrides, bookings] = await Promise.all([
    db.query.interviewers.findMany({
      where: and(
        eq(interviewers.orgId, scope),
        eq(interviewers.isActive, true),
        ctx.application.assignedInterviewerId
          ? eq(interviewers.userId, ctx.application.assignedInterviewerId)
          : undefined,
      ),
    }),
    db.query.interviewerAvailability.findMany({ where: eq(interviewerAvailability.orgId, scope) }),
    db.query.availabilityOverrides.findMany({ where: eq(availabilityOverrides.orgId, scope) }),
    db.query.interviewBookings.findMany({
      where: and(eq(interviewBookings.orgId, scope), eq(interviewBookings.status, "confirmed")),
    }),
  ]);
  const now = new Date();
  const all = await Promise.all(
    people.map(async (person) => {
      if (!person.googleCalendarId || person.schedulingType !== "google") return [];
      try {
        const busy = prefetchedBusy
          ? prefetchedBusy.get(person.id)
          : await fetchBusy(
              { userId: person.userId, googleCalendarId: person.googleCalendarId },
              ctx.link.maxDaysAhead,
              now,
            );
        if (!busy) return [];
        return generateSlots(
          person.id,
          patterns
            .filter((row) => row.interviewerId === person.id)
            .map((row) => ({
              day_of_week: row.dayOfWeek,
              start_time: row.startTime,
              end_time: row.endTime,
              timezone: row.timezone,
            })),
          overrides
            .filter(
              (row) =>
                row.interviewerId === person.id && (row.overrideType === "block" || row.overrideType === "available"),
            )
            .map((row) => ({
              override_date: row.overrideDate,
              override_type: row.overrideType as "block" | "available",
              start_time: row.startTime,
              end_time: row.endTime,
            })),
          busy,
          bookings
            .filter((row) => row.interviewerId === person.id)
            .map((row) => ({ starts_at: row.startsAt, ends_at: row.endsAt })),
          {
            duration_minutes: ctx.link.durationMinutes,
            buffer_before_minutes: ctx.link.bufferBeforeMinutes,
            buffer_after_minutes: ctx.link.bufferAfterMinutes,
            min_notice_hours: ctx.link.minNoticeHours,
            max_days_ahead: ctx.link.maxDaysAhead,
          },
          "UTC",
        ).map((slot) => ({
          start: slot.start.toISOString(),
          end: slot.end.toISOString(),
          interviewerId: slot.interviewerId,
        }));
      } catch (error) {
        logError(error, { action: "publicBooking.availability", extra: { orgId: scope, interviewerId: person.id } });
        return [];
      }
    }),
  );
  return all.flat().sort((a, b) => a.start.localeCompare(b.start));
}
export async function getPublicBookingSlots(token: string, orgId?: string) {
  return { slots: await slotsForContext(await context(token, orgId)) };
}
export async function bookPublicInterview(
  token: string,
  raw: z.infer<typeof publicBookingInputSchema>,
  orgId?: string,
) {
  const input = publicBookingInputSchema.parse(raw);
  const ctx = await context(token, orgId);
  // Google busy data is fetched here, not inside validateAvailability: that callback runs while
  // the interviewer advisory lock and the application row lock are held, and a slow provider
  // call there would block every booking for this interviewer until it times out.
  const prefetchedBusy = new Map<string, BusySlot[]>();
  const person = await dbAdmin.query.interviewers.findFirst({
    where: and(eq(interviewers.id, input.interviewerId), eq(interviewers.orgId, ctx.orgId)),
  });
  if (person?.googleCalendarId && person.schedulingType === "google") {
    try {
      prefetchedBusy.set(
        person.id,
        await fetchBusy(
          { userId: person.userId, googleCalendarId: person.googleCalendarId },
          ctx.link.maxDaysAhead,
          new Date(),
        ),
      );
    } catch (error) {
      logError(error, { action: "publicBooking.prefetchBusy", extra: { orgId: ctx.orgId, interviewerId: person.id } });
    }
  }
  const result = await createInterviewBooking({
    applicationId: ctx.application.id,
    orgId: ctx.orgId,
    bookingLinkId: ctx.link.id,
    interviewerId: input.interviewerId,
    candidateName: ctx.profile.name ?? "Applicant",
    candidateEmail: ctx.profile.email ?? "",
    candidateTimezone: input.candidateTimezone,
    startsAt: new Date(input.slotStart),
    endsAt: new Date(new Date(input.slotStart).getTime() + ctx.link.durationMinutes * 60000),
    validateAvailability: async (tx) => {
      const current = await context(token, ctx.orgId, tx);
      return (await slotsForContext(current, tx, prefetchedBusy)).some(
        (slot) => slot.start === input.slotStart && slot.interviewerId === input.interviewerId,
      );
    },
  });
  // An archived event is refused inside the booking transaction (ADR-132): the API adapters map
  // EventReadOnlyError to 403 EVENT_READ_ONLY.
  if (!result.success && result.code === "EVENT_READ_ONLY") throw new EventReadOnlyError();
  if (!result.success) throw new PublicBookingError(result.status === 409 ? 409 : 503, result.error);
  return {
    booking: {
      id: result.data.bookingId,
      startsAt: result.data.startsAt,
      endsAt: result.data.endsAt,
      meetLink: result.data.meetLink ?? null,
    },
  };
}
export async function cancelPublicInterview(token: string, bookingId: string, orgId?: string) {
  const ctx = await context(token, orgId);
  const cancelled = await dbAdmin.transaction(async (tx) => {
    // Lock order (context/knowledge/patterns/event-row-lock-order.md): org, the applicant's profile,
    // then the application. The cancellation updates the profile; taking the application first
    // deadlocked with a transition holding the applicant's profile (40P01).
    const locked = await lockApplicationProfiles(tx, ctx.orgId, ctx.application.id, [ctx.profile.id]).catch(
      (error: unknown) => {
        if (error instanceof NotFoundError) return null;
        throw error;
      },
    );
    if (!locked || locked.userId !== ctx.profile.id) throw new PublicBookingError(409, "Interview is not scheduled");
    const [application] = await tx
      .select()
      .from(applications)
      .where(and(eq(applications.id, ctx.application.id), eq(applications.orgId, ctx.orgId)));
    if (application?.status !== "interview_scheduled") throw new PublicBookingError(409, "Interview is not scheduled");
    const [booking] = await tx
      .update(interviewBookings)
      .set({
        status: "cancelled",
        cancelledAt: new Date().toISOString(),
        cancelledBy: ctx.profile.id,
        cancellationReason: "Cancelled by applicant",
      })
      .where(
        and(
          eq(interviewBookings.id, bookingId),
          eq(interviewBookings.applicationId, ctx.application.id),
          eq(interviewBookings.orgId, ctx.orgId),
          eq(interviewBookings.status, "confirmed"),
        ),
      )
      .returning();
    if (!booking) throw new PublicBookingError(404, "Booking not found");
    await tx
      .update(applications)
      .set({ status: "invite_sent", interviewScheduledAt: null })
      .where(and(eq(applications.id, ctx.application.id), eq(applications.orgId, ctx.orgId)));
    await tx
      .update(profiles)
      .set({ status: "invite_sent" })
      .where(and(eq(profiles.id, ctx.profile.id), eq(profiles.orgId, ctx.orgId)));
    return booking;
  });
  if (cancelled.googleEventId) {
    try {
      const interviewer = await dbAdmin.query.interviewers.findFirst({
        where: and(eq(interviewers.id, cancelled.interviewerId), eq(interviewers.orgId, ctx.orgId)),
      });
      if (interviewer?.googleCalendarId)
        await cancelCalendarEvent(
          await getValidGoogleAccessToken(interviewer.userId),
          interviewer.googleCalendarId,
          cancelled.googleEventId,
        );
    } catch (error) {
      logError(error, { action: "publicBooking.cancelCalendar" });
    }
  }
  try {
    const [org, interviewer] = await Promise.all([
      dbAdmin.query.organizations.findFirst({ where: eq(organizations.id, ctx.orgId) }),
      dbAdmin.query.interviewers.findFirst({
        where: and(eq(interviewers.id, cancelled.interviewerId), eq(interviewers.orgId, ctx.orgId)),
      }),
    ]);
    const interviewerProfile = interviewer
      ? await dbAdmin.query.profiles.findFirst({
          where: and(eq(profiles.id, interviewer.userId), eq(profiles.orgId, ctx.orgId)),
        })
      : null;
    const origin =
      org?.customDomain && org.customDomainVerifiedAt ? `https://${org.customDomain}` : org ? orgOrigin(org.slug) : "";
    for (const recipient of [
      { email: ctx.profile.email, userId: ctx.profile.id, isInterviewerCopy: false },
      { email: interviewerProfile?.email, userId: interviewerProfile?.id, isInterviewerCopy: true },
    ]) {
      if (!recipient.email || !recipient.userId) continue;
      const props = await getEmailSendProps(
        recipient.isInterviewerCopy ? "interview_cancellation_interviewer" : "interview_cancellation_candidate",
        {
          candidateName: ctx.profile.name ?? "Applicant",
          rebookUrl: `${origin}/schedule/${token}`,
          wasAtDate: new Date(cancelled.startsAt).toLocaleString("en-US", { timeZone: cancelled.candidateTimezone }),
        },
        { defaultSubject: "Interview cancelled", orgId: ctx.orgId },
      );
      const delivery = await sendEmail({
        orgId: ctx.orgId,
        memberId: recipient.userId,
        to: recipient.email,
        subject: props.subject,
        emailType: "interview_cancellation",
        react: InterviewCancellationEmail({
          candidateName: ctx.profile.name ?? "Applicant",
          wasAt: new Date(cancelled.startsAt),
          timezone: cancelled.candidateTimezone,
          rebookUrl: `${origin}/schedule/${token}`,
          isInterviewerCopy: recipient.isInterviewerCopy,
          campName: org?.name,
          content: props.templateContent,
          baseContent: props.baseContent,
        }),
      });
      if (!delivery.success)
        logError(new Error(delivery.error ?? "Cancellation notification failed"), {
          action: "publicBooking.cancelNotification",
        });
    }
  } catch (error) {
    logError(error, { action: "publicBooking.cancelNotification" });
  }
  return { cancelled: true as const };
}
