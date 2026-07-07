import type { DbSchema } from "@playa-os/db/client";
import { applications, interviewBookings, interviewers } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, not, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import { cancelCalendarEvent, createCalendarEvent } from "../google/calendar";
import { getValidGoogleAccessToken } from "../google/tokens";
import { resolveToken } from "./tokens";

async function resolveInterviewerId(
  tx: PostgresJsDatabase<DbSchema>,
  orgId: string,
  preferredId?: string,
): Promise<string> {
  if (preferredId) {
    const exists = await tx.query.interviewers.findFirst({
      columns: { id: true },
      where: and(eq(interviewers.id, preferredId), eq(interviewers.orgId, orgId), eq(interviewers.isActive, true)),
    });
    if (exists) return preferredId;
  }
  const first = await tx.query.interviewers.findFirst({
    columns: { id: true },
    where: and(eq(interviewers.orgId, orgId), eq(interviewers.isActive, true)),
  });
  if (!first) throw new Error("No active interviewers available");
  return first.id;
}

export interface BookSlotInput {
  slotUtcStart: string;
  name: string;
  email: string;
  interviewerId?: string;
  timezone?: string;
}

export interface BookSlotResult {
  bookingId: string;
  applicationStatus: string;
}

// ── Calendar sync helpers (fire-and-forget) ──

/**
 * Sync a confirmed booking to the interviewer's Google Calendar.
 * Fire-and-forget — errors are logged, never thrown to the caller.
 */
async function syncBookingToCalendar(
  bookingId: string,
  interviewerId: string,
  candidateName: string,
  candidateEmail: string,
  startsAt: string,
  endsAt: string,
  timezone: string,
): Promise<void> {
  try {
    // Fetch interviewer's user + calendar config
    const { dbAdmin } = await import("@playa-os/db/client");
    const interviewer = await dbAdmin.query.interviewers.findFirst({
      columns: { id: true, userId: true, googleCalendarId: true },
      where: eq(interviewers.id, interviewerId),
    });
    if (!interviewer?.googleCalendarId) return;
    if (interviewer.googleCalendarId === "primary") return; // not configured for calendar sync

    const accessToken = await getValidGoogleAccessToken(interviewer.userId);
    const { eventId } = await createCalendarEvent(accessToken, interviewer.googleCalendarId, {
      summary: `Interview: ${candidateName}`,
      description: `Interview with ${candidateName} (${candidateEmail})`,
      start: new Date(startsAt),
      end: new Date(endsAt),
      attendeeEmail: candidateEmail,
      timeZone: timezone,
    });

    // Store the Google event ID on the booking for future cancel/update
    await dbAdmin.update(interviewBookings).set({ googleEventId: eventId }).where(eq(interviewBookings.id, bookingId));
  } catch (err) {
    logError(err, { action: "syncBookingToCalendar", extra: { bookingId, interviewerId } });
  }
}

/**
 * Remove a cancelled booking from the interviewer's Google Calendar.
 * Fire-and-forget — 404s (already deleted) are silently ignored.
 */
async function syncCancelToCalendar(
  bookingId: string,
  interviewerId: string,
  googleEventId?: string | null,
): Promise<void> {
  if (!googleEventId) return;
  try {
    const { dbAdmin } = await import("@playa-os/db/client");
    const interviewer = await dbAdmin.query.interviewers.findFirst({
      columns: { id: true, userId: true, googleCalendarId: true },
      where: eq(interviewers.id, interviewerId),
    });
    if (!interviewer?.googleCalendarId || interviewer.googleCalendarId === "primary") return;

    const accessToken = await getValidGoogleAccessToken(interviewer.userId);
    await cancelCalendarEvent(accessToken, interviewer.googleCalendarId, googleEventId);
  } catch (err) {
    logError(err, { action: "syncCancelToCalendar", extra: { bookingId, interviewerId } });
  }
}

// ── Public API ──

/**
 * Book a time slot atomically. Uses a transaction to prevent double-booking.
 * After commit: fire-and-forget Google Calendar sync (PLA-727).
 */
export async function bookSlot(
  client: PostgresJsDatabase<DbSchema>,
  token: string,
  slotDurationMs: number,
  input: BookSlotInput,
): Promise<BookSlotResult> {
  const tz = input.timezone ?? "America/Los_Angeles";

  const result = await client.transaction(async (tx) => {
    const tokenRow = await resolveToken(tx, token);
    if (!tokenRow) throw new Error("Token not found or expired");

    const slotEnd = new Date(new Date(input.slotUtcStart).getTime() + slotDurationMs).toISOString();

    const conflict = await tx.query.interviewBookings.findFirst({
      columns: { id: true },
      where: and(
        eq(interviewBookings.orgId, tokenRow.orgId),
        not(eq(interviewBookings.status, "cancelled")),
        sql`${interviewBookings.startsAt} < ${slotEnd}`,
        sql`${interviewBookings.endsAt} > ${input.slotUtcStart}`,
      ),
    });
    if (conflict) throw new Error("Slot already booked");

    const interviewerId = await resolveInterviewerId(tx, tokenRow.orgId, input.interviewerId);

    const [booking] = await tx
      .insert(interviewBookings)
      .values({
        orgId: tokenRow.orgId,
        applicationId: tokenRow.applicationId,
        bookingLinkId: tokenRow.bookingLinkId,
        interviewerId,
        candidateName: input.name,
        candidateEmail: input.email,
        candidateTimezone: tz,
        startsAt: input.slotUtcStart,
        endsAt: slotEnd,
        status: "confirmed",
      })
      .returning({ id: interviewBookings.id });

    if (!booking) throw new Error("Failed to create booking");

    await tx
      .update(applications)
      .set({ status: "interview_scheduled" })
      .where(and(eq(applications.id, tokenRow.applicationId), eq(applications.orgId, tokenRow.orgId)));

    return { bookingId: booking.id, interviewerId };
  });

  // Fire-and-forget calendar sync (PLA-727)
  syncBookingToCalendar(
    result.bookingId,
    result.interviewerId,
    input.name,
    input.email,
    input.slotUtcStart,
    new Date(new Date(input.slotUtcStart).getTime() + slotDurationMs).toISOString(),
    tz,
  ).catch(() => {
    /* fire-and-forget — errors logged in helper */
  });

  return { bookingId: result.bookingId, applicationStatus: "interview_scheduled" };
}

/**
 * Cancel a booking by token. Reverts application → invite_sent.
 * After: fire-and-forget Google Calendar event deletion (PLA-727).
 */
export async function cancelBooking(client: PostgresJsDatabase<DbSchema>, token: string): Promise<BookSlotResult> {
  const tokenRow = await resolveToken(client, token);
  if (!tokenRow) throw new Error("Token not found or expired");

  const booking = await client.query.interviewBookings.findFirst({
    columns: { id: true, interviewerId: true, googleEventId: true },
    where: and(
      eq(interviewBookings.applicationId, tokenRow.applicationId),
      eq(interviewBookings.orgId, tokenRow.orgId),
      not(eq(interviewBookings.status, "cancelled")),
    ),
  });
  if (!booking) throw new Error("No active booking found");

  await client
    .update(interviewBookings)
    .set({ status: "cancelled", cancelledAt: new Date().toISOString() })
    .where(eq(interviewBookings.id, booking.id));

  await client
    .update(applications)
    .set({ status: "invite_sent" })
    .where(and(eq(applications.id, tokenRow.applicationId), eq(applications.orgId, tokenRow.orgId)));

  // Fire-and-forget calendar event deletion (PLA-727)
  if (booking.interviewerId) {
    syncCancelToCalendar(booking.id, booking.interviewerId, booking.googleEventId).catch(() => {
      /* fire-and-forget */
    });
  }

  return { bookingId: booking.id, applicationStatus: "invite_sent" };
}

/**
 * Reschedule a booking to a new slot. Cancels existing + creates new.
 * Calendar events are synced automatically by bookSlot + cancelBooking.
 */
export async function rescheduleBooking(
  client: PostgresJsDatabase<DbSchema>,
  token: string,
  slotDurationMs: number,
  newSlotUtcStart: string,
): Promise<BookSlotResult> {
  const { bookingId: oldId } = await cancelBooking(client, token);

  const tokenRow = await resolveToken(client, token);
  if (!tokenRow) throw new Error("Token expired during reschedule");

  const oldBooking = await client.query.interviewBookings.findFirst({
    columns: { candidateName: true, candidateEmail: true },
    where: eq(interviewBookings.id, oldId),
  });

  return bookSlot(client, token, slotDurationMs, {
    slotUtcStart: newSlotUtcStart,
    name: oldBooking?.candidateName ?? "",
    email: oldBooking?.candidateEmail ?? "",
  });
}
