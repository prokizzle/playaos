import type { AvailabilityWindow, AvailableSlot, ExistingBookingWindow, SlotParams } from "./slot-types";

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export function selectActiveAvailabilityWindows<T extends AvailabilityWindow>(
  windows: T[],
  interviewerIds: string[],
): T[] {
  const ids = new Set(interviewerIds);
  return windows.filter((window) => ids.has(window.interviewerId));
}

export function isSlotBlocked(
  slotStart: number,
  slotEnd: number,
  bookings: ExistingBookingWindow[],
  params: Pick<SlotParams, "bufferBeforeMinutes" | "bufferAfterMinutes">,
): boolean {
  const blockedStart = slotStart - params.bufferBeforeMinutes * MINUTE_MS;
  const blockedEnd = slotEnd + params.bufferAfterMinutes * MINUTE_MS;

  return bookings.some(
    (booking) => new Date(booking.startsAt).getTime() < blockedEnd && new Date(booking.endsAt).getTime() > blockedStart,
  );
}

export function buildSlotsForWindows(input: {
  now: Date;
  windows: AvailabilityWindow[];
  bookings: ExistingBookingWindow[];
  params: SlotParams;
}): AvailableSlot[] {
  const minStart = new Date(input.now.getTime() + input.params.minNoticeHours * HOUR_MS);
  const slotMs = input.params.durationMinutes * MINUTE_MS;
  const slots: AvailableSlot[] = [];

  for (let day = 0; day < input.params.maxDaysAhead; day++) {
    const date = new Date(input.now.getTime() + day * DAY_MS);

    for (const window of input.windows.filter((w) => w.dayOfWeek === date.getUTCDay())) {
      const [startH, startM] = window.startTime.split(":").map(Number);
      const [endH, endM] = window.endTime.split(":").map(Number);
      const windowStart = new Date(date);
      windowStart.setUTCHours(startH, startM, 0, 0);
      const windowEnd = new Date(date);
      windowEnd.setUTCHours(endH, endM, 0, 0);

      for (let cursor = windowStart.getTime(); cursor + slotMs <= windowEnd.getTime(); cursor += slotMs) {
        if (cursor < minStart.getTime()) continue;
        const slotEnd = cursor + slotMs;
        if (!isSlotBlocked(cursor, slotEnd, input.bookings, input.params)) {
          slots.push({ startsAt: new Date(cursor).toISOString(), endsAt: new Date(slotEnd).toISOString() });
        }
      }
    }
  }

  return slots;
}
