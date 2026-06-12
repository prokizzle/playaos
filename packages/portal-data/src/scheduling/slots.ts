import type { DbSchema } from "@playa-os/db/client";
import { bookingLinks, interviewBookings, interviewerAvailability, interviewers } from "@playa-os/db/schema";
import { and, eq, not } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

export interface AvailableSlot {
  startsAt: string;
  endsAt: string;
  interviewerName?: string;
}

interface SlotParams {
  durationMinutes: number;
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
  minNoticeHours: number;
  maxDaysAhead: number;
}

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
  const now = new Date();
  const minStart = new Date(now.getTime() + params.minNoticeHours * 60 * 60 * 1000);
  const _maxEnd = new Date(now.getTime() + params.maxDaysAhead * 24 * 60 * 60 * 1000);

  // Fetch active interviewers
  const activeInterviewers = await client
    .select({ id: interviewers.id, userId: interviewers.userId })
    .from(interviewers)
    .where(and(eq(interviewers.orgId, orgId), eq(interviewers.isActive, true)));

  const interviewerIds = activeInterviewers.map((i) => i.id);
  if (interviewerIds.length === 0) return [];

  // Fetch availability windows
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

  const filteredWindows = windows.filter((w) => interviewerIds.some((id) => id === w.interviewerId));
  if (filteredWindows.length === 0) return [];

  // Fetch existing bookings that overlap the range
  const existingBookings = await client
    .select({
      startsAt: interviewBookings.startsAt,
      endsAt: interviewBookings.endsAt,
    })
    .from(interviewBookings)
    .where(and(eq(interviewBookings.orgId, orgId), not(eq(interviewBookings.status, "cancelled"))));

  const slots: AvailableSlot[] = [];
  const slotMs = params.durationMinutes * 60 * 1000;
  const bufferBeforeMs = params.bufferBeforeMinutes * 60 * 1000;
  const bufferAfterMs = params.bufferAfterMinutes * 60 * 1000;

  for (let day = 0; day < params.maxDaysAhead; day++) {
    const date = new Date(now.getTime() + day * 24 * 60 * 60 * 1000);
    if (date < minStart) continue;

    const dayOfWeek = date.getDay();
    const dayWindows = filteredWindows.filter((w) => w.dayOfWeek === dayOfWeek);

    for (const w of dayWindows) {
      const [startH, startM] = w.startTime.split(":").map(Number);
      const [endH, endM] = w.endTime.split(":").map(Number);

      const windowStart = new Date(date);
      windowStart.setHours(startH, startM, 0, 0);
      const windowEnd = new Date(date);
      windowEnd.setHours(endH, endM, 0, 0);

      let cursor = windowStart.getTime();
      while (cursor + slotMs <= windowEnd.getTime()) {
        const slotStart = cursor;
        const slotEnd = cursor + slotMs;

        // Check overlap with existing bookings (including buffers)
        const blockedStart = slotStart - bufferBeforeMs;
        const blockedEnd = slotEnd + bufferAfterMs;
        const isBlocked = existingBookings.some(
          (b) => new Date(b.startsAt).getTime() < blockedEnd && new Date(b.endsAt).getTime() > blockedStart,
        );

        if (!isBlocked) {
          slots.push({
            startsAt: new Date(slotStart).toISOString(),
            endsAt: new Date(slotEnd).toISOString(),
          });
        }

        cursor += slotMs;
      }
    }
  }

  return slots;
}
