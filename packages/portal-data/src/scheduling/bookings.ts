import type { DbSchema } from "@playa-os/db/client";
import { applications, interviewBookings, interviewers } from "@playa-os/db/schema";
import { and, eq, not, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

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
  // Fallback: first active interviewer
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

/**
 * Book a time slot atomically. Uses a transaction to prevent double-booking.
 */
export async function bookSlot(
  client: PostgresJsDatabase<DbSchema>,
  token: string,
  slotDurationMs: number,
  input: BookSlotInput,
): Promise<BookSlotResult> {
  return client.transaction(async (tx) => {
    // Resolve token within the transaction
    const tokenRow = await resolveToken(tx, token);
    if (!tokenRow) throw new Error("Token not found or expired");

    const slotEnd = new Date(new Date(input.slotUtcStart).getTime() + slotDurationMs).toISOString();

    // Check no conflicting booking exists
    const conflict = await tx.query.interviewBookings.findFirst({
      columns: { id: true },
      where: and(
        eq(interviewBookings.orgId, tokenRow.orgId),
        not(eq(interviewBookings.status, "cancelled")),
        // Overlap: existing.startsAt < slotEnd AND existing.endsAt > slotStart
        sql`${interviewBookings.startsAt} < ${slotEnd}`,
        sql`${interviewBookings.endsAt} > ${input.slotUtcStart}`,
      ),
    });
    if (conflict) throw new Error("Slot already booked");

    // Resolve interviewer (preferred or first available)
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
        candidateTimezone: input.timezone ?? "America/Los_Angeles",
        startsAt: input.slotUtcStart,
        endsAt: slotEnd,
        status: "confirmed",
      })
      .returning({ id: interviewBookings.id });

    if (!booking) throw new Error("Failed to create booking");

    // Transition application → interview_scheduled
    await tx
      .update(applications)
      .set({ status: "interview_scheduled" })
      .where(and(eq(applications.id, tokenRow.applicationId), eq(applications.orgId, tokenRow.orgId)));

    return { bookingId: booking.id, applicationStatus: "interview_scheduled" };
  });
}

/**
 * Cancel a booking by token. Reverts application → invite_sent.
 */
export async function cancelBooking(client: PostgresJsDatabase<DbSchema>, token: string): Promise<BookSlotResult> {
  const tokenRow = await resolveToken(client, token);
  if (!tokenRow) throw new Error("Token not found or expired");

  const booking = await client.query.interviewBookings.findFirst({
    columns: { id: true },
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

  return { bookingId: booking.id, applicationStatus: "invite_sent" };
}

/**
 * Reschedule a booking to a new slot. Cancels existing + creates new.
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
