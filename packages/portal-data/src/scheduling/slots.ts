import type { DbSchema } from "@playa-os/db/client";
import { bookingLinks, interviewBookings, interviewerAvailability, interviewers } from "@playa-os/db/schema";
import { and, eq, not } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import { buildSlotsForWindows, selectActiveAvailabilityWindows } from "./slot-selectors";
import type { AvailableSlot, SlotParams } from "./slot-types";

export type { AvailableSlot } from "./slot-types";

/** Load slot computation parameters from a booking link. */
export async function getSlotParams(
  client: PostgresJsDatabase<DbSchema>,
  bookingLinkId: string,
): Promise<SlotParams | null> {
  const link = await client.query.bookingLinks.findFirst({
    columns: {
      durationMinutes: true,
      bufferBeforeMinutes: true,
      bufferAfterMinutes: true,
      minNoticeHours: true,
      maxDaysAhead: true,
    },
    where: and(eq(bookingLinks.id, bookingLinkId), eq(bookingLinks.isActive, true)),
  });

  if (!link) return null;

  return {
    durationMinutes: link.durationMinutes,
    bufferBeforeMinutes: link.bufferBeforeMinutes,
    bufferAfterMinutes: link.bufferAfterMinutes,
    minNoticeHours: link.minNoticeHours,
    maxDaysAhead: link.maxDaysAhead,
  };
}

/**
 * Compute available interview slots by subtracting existing bookings
 * from interviewer availability windows. Parameters come from the
 * booking link configuration.
 */
export async function computeAvailableSlots(
  client: PostgresJsDatabase<DbSchema>,
  orgId: string,
  params: SlotParams,
): Promise<AvailableSlot[]> {
  const activeInterviewers = await client
    .select({ id: interviewers.id, userId: interviewers.userId })
    .from(interviewers)
    .where(and(eq(interviewers.orgId, orgId), eq(interviewers.isActive, true)));

  const interviewerIds = activeInterviewers.map((i) => i.id);
  if (interviewerIds.length === 0) return [];

  const windows = await client
    .select({
      interviewerId: interviewerAvailability.interviewerId,
      dayOfWeek: interviewerAvailability.dayOfWeek,
      startTime: interviewerAvailability.startTime,
      endTime: interviewerAvailability.endTime,
    })
    .from(interviewerAvailability)
    .where(eq(interviewerAvailability.orgId, orgId))
    .orderBy(interviewerAvailability.dayOfWeek, interviewerAvailability.startTime);

  const filteredWindows = selectActiveAvailabilityWindows(windows, interviewerIds);
  if (filteredWindows.length === 0) return [];

  const existingBookings = await client
    .select({
      startsAt: interviewBookings.startsAt,
      endsAt: interviewBookings.endsAt,
    })
    .from(interviewBookings)
    .where(and(eq(interviewBookings.orgId, orgId), not(eq(interviewBookings.status, "cancelled"))));

  return buildSlotsForWindows({ now: new Date(), windows: filteredWindows, bookings: existingBookings, params });
}
