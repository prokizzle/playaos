import type { DbSchema } from "@playa-os/db/client";
import { applications, interviewBookings, interviewers } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, ne, not, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import { lockApplicationProfiles, lockApplicationProfilesForWrite } from "../applications/profile-write-lock";
import { cancelCalendarEvent, createCalendarEvent } from "../google/calendar";
import { getValidGoogleAccessToken } from "../google/tokens";
import { resolveToken } from "./tokens";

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
    const { googleEventId } = await createCalendarEvent(accessToken, interviewer.googleCalendarId, {
      summary: `Interview: ${candidateName}`,
      description: `Interview with ${candidateName} (${candidateEmail})`,
      start: new Date(startsAt),
      end: new Date(endsAt),
      attendeeEmail: candidateEmail,
      timeZone: timezone,
    });

    // Store the Google event ID on the booking for future cancel/update
    await dbAdmin.update(interviewBookings).set({ googleEventId }).where(eq(interviewBookings.id, bookingId));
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
    return bookInTx(tx, tokenRow, slotDurationMs, { ...input, timezone: tz });
  });
  syncNewBooking(
    result.bookingId,
    result.interviewerId,
    input.name,
    input.email,
    input.slotUtcStart,
    slotDurationMs,
    tz,
  );
  return { bookingId: result.bookingId, applicationStatus: "interview_scheduled" };
}

/**
 * Cancel a booking by token. Reverts application → invite_sent.
 * After: fire-and-forget Google Calendar event deletion (PLA-727).
 *
 * Allowed on an archived event (ADR-132 exemption, playa-0i3qp.11.2.39): interviewer time is an
 * org-wide resource shared across events, so a stale booking must stay releasable. It still runs in
 * one transaction under the lock order (org, applicant profile, application), with no event check.
 */
export async function cancelBooking(client: PostgresJsDatabase<DbSchema>, token: string): Promise<BookSlotResult> {
  const cancelled = await client.transaction(async (tx) => {
    const tokenRow = await resolveToken(tx, token);
    if (!tokenRow) throw new Error("Token not found or expired");
    const applicantId = await applicationApplicant(tx, tokenRow);
    await lockApplicationProfiles(tx, tokenRow.orgId, tokenRow.applicationId, [applicantId]);
    await assertApplicationStatus(tx, tokenRow, CANCELLABLE_APPLICATION_STATUSES);
    const booking = await activeBooking(tx, tokenRow);
    if (!booking) throw new Error("No active booking found");
    await cancelBookingRow(tx, tokenRow.orgId, booking.id);
    await tx
      .update(applications)
      .set({ status: "invite_sent" })
      .where(and(eq(applications.id, tokenRow.applicationId), eq(applications.orgId, tokenRow.orgId)));
    return booking;
  });
  syncCancelled(cancelled);
  return { bookingId: cancelled.id, applicationStatus: "invite_sent" };
}

/**
 * Reschedule a booking to a new slot, in one transaction: the old booking is cancelled only after
 * the new one passed every check, so a refused reschedule (archived event, taken slot) leaves it in
 * place. Calendar events are synced after commit.
 */
export async function rescheduleBooking(
  client: PostgresJsDatabase<DbSchema>,
  token: string,
  slotDurationMs: number,
  newSlotUtcStart: string,
): Promise<BookSlotResult> {
  const result = await client.transaction(async (tx) => {
    const tokenRow = await resolveToken(tx, token);
    if (!tokenRow) throw new Error("Token expired during reschedule");
    const old = await activeBooking(tx, tokenRow);
    if (!old) throw new Error("No active booking found");
    const booked = await bookInTx(tx, tokenRow, slotDurationMs, {
      slotUtcStart: newSlotUtcStart,
      name: old.candidateName ?? "",
      email: old.candidateEmail ?? "",
      timezone: "America/Los_Angeles",
      replacesBookingId: old.id,
    });
    return { booked, old };
  });
  syncCancelled(result.old);
  syncNewBooking(
    result.booked.bookingId,
    result.booked.interviewerId,
    result.old.candidateName ?? "",
    result.old.candidateEmail ?? "",
    newSlotUtcStart,
    slotDurationMs,
    "America/Los_Angeles",
  );
  return { bookingId: result.booked.bookingId, applicationStatus: "interview_scheduled" };
}

/** A reschedule's old booking was cancelled or replaced after the caller read it. */
export const BOOKING_CHANGED = "Booking changed during reschedule; reload and try again";
export const SLOT_TAKEN = "Slot already booked";
export const ALREADY_BOOKED = "This application already has a booking; reschedule it instead";
export const NOT_BOOKABLE = "This application can no longer be scheduled";

/** Why the booking layer refused a slot. A stable code, so callers never match on the message. */
export type BookingConflictCode = "slot_taken" | "booking_changed" | "already_booked" | "not_bookable";

const CONFLICT_MESSAGES: Record<BookingConflictCode, string> = {
  slot_taken: SLOT_TAKEN,
  booking_changed: BOOKING_CHANGED,
  already_booked: ALREADY_BOOKED,
  not_bookable: NOT_BOOKABLE,
};

/** A booking refused by its own rules (slot, reschedule race, one booking per application). */
export class BookingConflictError extends Error {
  readonly code: BookingConflictCode;

  constructor(code: BookingConflictCode) {
    super(CONFLICT_MESSAGES[code]);
    this.name = "BookingConflictError";
    this.code = code;
  }
}

/**
 * Matched by class and by name plus a known code: a second copy of this package (a transpiled
 * workspace dependency) makes `instanceof` false, but the name and code survive.
 */
export function bookingConflictCode(err: unknown): BookingConflictCode | null {
  if (err instanceof BookingConflictError) return err.code;
  if (!(err instanceof Error) || err.name !== "BookingConflictError") return null;
  const code = (err as { code?: unknown }).code;
  return typeof code === "string" && code in CONFLICT_MESSAGES ? (code as BookingConflictCode) : null;
}

type BookingTx = Parameters<Parameters<PostgresJsDatabase<DbSchema>["transaction"]>[0]>[0];
type TokenRow = NonNullable<Awaited<ReturnType<typeof resolveToken>>>;

/**
 * Book a slot inside `tx`, in the order of context/knowledge/patterns/event-row-lock-order.md, the
 * same as `createInterviewBooking`:
 * 1. the interviewer's slot advisory lock (`orgId:interviewerId`), so two bookings for one
 *    interviewer serialize the same way on every surface;
 * 2. org KEY SHARE, the applicant's and the interviewer's profiles in id order, the application,
 *    then its event FOR SHARE (`lockApplicationProfilesForWrite`): an archived event refuses the
 *    booking with `EventReadOnlyError` before any write (ADR-132, playa-0i3qp.11.2.39);
 * 3. a reschedule re-reads the active booking under those locks and refuses with
 *    `booking_changed` when it is no longer `replacesBookingId`: the caller read it unlocked, so a
 *    concurrent reschedule or cancel may have committed since (two confirmed replacements, or an
 *    undone cancel);
 * 4. one confirmed booking per application (`already_booked`), then the interviewer's slot conflict
 *    (`slot_taken`), both excluding `replacesBookingId`; then the replaced booking's cancel
 *    (reschedule), the insert and the update.
 */
async function bookInTx(
  tx: BookingTx,
  tokenRow: TokenRow,
  slotDurationMs: number,
  input: BookSlotInput & { timezone: string; replacesBookingId?: string },
): Promise<{ bookingId: string; interviewerId: string }> {
  const { orgId, applicationId } = tokenRow;
  const slotEnd = new Date(new Date(input.slotUtcStart).getTime() + slotDurationMs).toISOString();
  const applicantId = await applicationApplicant(tx, tokenRow);
  const interviewer = await resolveInterviewer(tx, orgId, input.interviewerId);

  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${orgId}:${interviewer.id}`}))`);
  const locked = await lockApplicationProfilesForWrite(tx, orgId, applicationId, [applicantId, interviewer.userId]);
  // The applicant was read unlocked: if it changed, the wrong profile is locked.
  if (locked.userId !== applicantId) throw new Error("Application changed during booking");
  await assertApplicationStatus(tx, tokenRow, BOOKABLE_APPLICATION_STATUSES);
  if (input.replacesBookingId) {
    const current = await activeBooking(tx, tokenRow);
    if (current?.id !== input.replacesBookingId) throw new BookingConflictError("booking_changed");
  }

  // One confirmed booking per application, as `createInterviewBooking` enforces; a reschedule's
  // own booking is cancelled below. Completed, no-show and expired bookings are terminal, so a
  // follow-up interview can still be booked. The application row lock serializes two bookings for
  // it, whichever interviewer they pick.
  const otherApplicationBooking = await tx.query.interviewBookings.findFirst({
    columns: { id: true },
    where: and(
      eq(interviewBookings.orgId, orgId),
      eq(interviewBookings.applicationId, applicationId),
      eq(interviewBookings.status, "confirmed"),
      input.replacesBookingId ? ne(interviewBookings.id, input.replacesBookingId) : undefined,
    ),
  });
  if (otherApplicationBooking) throw new BookingConflictError("already_booked");

  // The interviewer's own calendar: the slot lock above is per interviewer, so the check is too.
  const conflict = await tx.query.interviewBookings.findFirst({
    columns: { id: true },
    where: and(
      eq(interviewBookings.orgId, orgId),
      eq(interviewBookings.interviewerId, interviewer.id),
      not(eq(interviewBookings.status, "cancelled")),
      sql`${interviewBookings.startsAt} < ${slotEnd}`,
      sql`${interviewBookings.endsAt} > ${input.slotUtcStart}`,
      input.replacesBookingId ? ne(interviewBookings.id, input.replacesBookingId) : undefined,
    ),
  });
  if (conflict) throw new BookingConflictError("slot_taken");

  if (input.replacesBookingId) await cancelBookingRow(tx, orgId, input.replacesBookingId);

  const [booking] = await tx
    .insert(interviewBookings)
    .values({
      orgId,
      applicationId,
      bookingLinkId: tokenRow.bookingLinkId,
      interviewerId: interviewer.id,
      candidateName: input.name,
      candidateEmail: input.email,
      candidateTimezone: input.timezone,
      startsAt: input.slotUtcStart,
      endsAt: slotEnd,
      status: "confirmed",
    })
    .returning({ id: interviewBookings.id });
  if (!booking) throw new Error("Failed to create booking");

  await tx
    .update(applications)
    .set({ status: "interview_scheduled" })
    .where(and(eq(applications.id, applicationId), eq(applications.orgId, orgId)));

  return { bookingId: booking.id, interviewerId: interviewer.id };
}

/**
 * A booking token may only move an application between the interview stages it was issued for.
 * Without this, a rejected applicant re-books from the invitation link and lands back in the
 * review queue (API-04). Read after the application row lock, so it cannot race a decision.
 */
const BOOKABLE_APPLICATION_STATUSES = ["invite_sent", "interview_scheduled"] as const;
const CANCELLABLE_APPLICATION_STATUSES = ["interview_scheduled"] as const;

async function assertApplicationStatus(tx: BookingTx, tokenRow: TokenRow, allowed: readonly string[]): Promise<void> {
  const [row] = await tx
    .select({ status: applications.status })
    .from(applications)
    .where(and(eq(applications.id, tokenRow.applicationId), eq(applications.orgId, tokenRow.orgId)));
  if (!row || !allowed.includes(row.status ?? "")) throw new BookingConflictError("not_bookable");
}

/** The application's applicant, read without a lock: the caller locks that profile next. */
async function applicationApplicant(tx: BookingTx, tokenRow: TokenRow): Promise<string> {
  const [row] = await tx
    .select({ userId: applications.userId })
    .from(applications)
    .where(and(eq(applications.id, tokenRow.applicationId), eq(applications.orgId, tokenRow.orgId)));
  if (!row) throw new Error("Application not found");
  return row.userId;
}

async function resolveInterviewer(
  tx: BookingTx,
  orgId: string,
  preferredId?: string,
): Promise<{ id: string; userId: string }> {
  const columns = { id: true, userId: true } as const;
  if (preferredId) {
    const exists = await tx.query.interviewers.findFirst({
      columns,
      where: and(
        eq(interviewers.id, preferredId.toLowerCase()),
        eq(interviewers.orgId, orgId),
        eq(interviewers.isActive, true),
      ),
    });
    if (exists) return exists;
  }
  const first = await tx.query.interviewers.findFirst({
    columns,
    where: and(eq(interviewers.orgId, orgId), eq(interviewers.isActive, true)),
  });
  if (!first) throw new Error("No active interviewers available");
  return first;
}

async function activeBooking(tx: BookingTx, tokenRow: TokenRow) {
  return tx.query.interviewBookings.findFirst({
    columns: { id: true, interviewerId: true, googleEventId: true, candidateName: true, candidateEmail: true },
    where: and(
      eq(interviewBookings.applicationId, tokenRow.applicationId),
      eq(interviewBookings.orgId, tokenRow.orgId),
      // Only a confirmed booking can be cancelled or replaced; completed and no-show are history.
      eq(interviewBookings.status, "confirmed"),
    ),
  });
}

async function cancelBookingRow(tx: BookingTx, orgId: string, bookingId: string): Promise<void> {
  await tx
    .update(interviewBookings)
    .set({ status: "cancelled", cancelledAt: new Date().toISOString() })
    .where(and(eq(interviewBookings.id, bookingId), eq(interviewBookings.orgId, orgId)));
}

/** Fire-and-forget calendar sync for a new booking (PLA-727); errors are logged in the helper. */
function syncNewBooking(
  bookingId: string,
  interviewerId: string,
  name: string,
  email: string,
  slotUtcStart: string,
  slotDurationMs: number,
  tz: string,
): void {
  const slotEnd = new Date(new Date(slotUtcStart).getTime() + slotDurationMs).toISOString();
  syncBookingToCalendar(bookingId, interviewerId, name, email, slotUtcStart, slotEnd, tz).catch(() => {
    /* fire-and-forget — errors logged in helper */
  });
}

/** Fire-and-forget calendar event deletion for a cancelled booking (PLA-727). */
function syncCancelled(booking: { id: string; interviewerId: string | null; googleEventId: string | null }): void {
  if (!booking.interviewerId) return;
  syncCancelToCalendar(booking.id, booking.interviewerId, booking.googleEventId).catch(() => {
    /* fire-and-forget */
  });
}
