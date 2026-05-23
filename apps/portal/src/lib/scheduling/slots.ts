// Interview slot calculation engine
// Computes available time slots based on interviewer availability,
// overrides, and Google Calendar busy times

import type { BusySlot } from "@playa-os/portal-data/google/calendar";
import { addDays, addMinutes, eachDayOfInterval, format, getDay, setHours, setMinutes, startOfDay } from "date-fns";
import { fromZonedTime, toZonedTime } from "date-fns-tz";

export interface AvailabilityPattern {
  day_of_week: number;
  start_time: string; // "HH:mm:ss"
  end_time: string;
  timezone: string;
}

export interface AvailabilityOverride {
  override_date: string; // "YYYY-MM-DD"
  override_type: "block" | "available";
  start_time: string | null;
  end_time: string | null;
}

export interface BookingConfig {
  duration_minutes: number;
  buffer_before_minutes: number;
  buffer_after_minutes: number;
  min_notice_hours: number;
  max_days_ahead: number;
}

export interface TimeSlot {
  start: Date;
  end: Date;
  interviewerId: string;
}

const DEFAULT_AVAILABILITY_TIMEZONE = "America/Los_Angeles";

/**
 * Parse time string "HH:mm:ss" into hours and minutes
 */
function parseTime(time: string): { hours: number; minutes: number } {
  const [hours, minutes] = time.split(":").map(Number);
  return { hours, minutes };
}

/**
 * Get available time ranges for a specific day based on patterns and overrides
 */
function getAvailabilityForDate(
  date: Date,
  patterns: AvailabilityPattern[],
  overrides: AvailabilityOverride[],
): Array<{ start: Date; end: Date; timezone: string }> {
  const overrideTimezone = patterns[0]?.timezone ?? DEFAULT_AVAILABILITY_TIMEZONE;
  const overrideLocalDate = toZonedTime(date, overrideTimezone);
  const dateStr = format(overrideLocalDate, "yyyy-MM-dd");

  // Check for date-specific overrides first
  const dateOverrides = overrides.filter((o) => o.override_date === dateStr);

  // If there's a block override, no availability
  if (dateOverrides.some((o) => o.override_type === "block")) {
    return [];
  }

  // If there are 'available' overrides, use those instead of patterns
  const availableOverrides = dateOverrides.filter((o) => o.override_type === "available");
  if (availableOverrides.length > 0) {
    return availableOverrides
      .filter(
        (o): o is typeof o & { start_time: string; end_time: string } => o.start_time !== null && o.end_time !== null,
      )
      .map((o) => {
        const { hours: startHours, minutes: startMinutes } = parseTime(o.start_time);
        const { hours: endHours, minutes: endMinutes } = parseTime(o.end_time);

        const timezone = overrideTimezone;
        const dayStart = startOfDay(overrideLocalDate);

        return {
          start: fromZonedTime(setMinutes(setHours(dayStart, startHours), startMinutes), timezone),
          end: fromZonedTime(setMinutes(setHours(dayStart, endHours), endMinutes), timezone),
          timezone,
        };
      });
  }

  // Use regular patterns for this day of week
  const dayPatterns = patterns.filter((p) => getDay(toZonedTime(date, p.timezone)) === p.day_of_week);

  return dayPatterns.map((pattern) => {
    const { hours: startHours, minutes: startMinutes } = parseTime(pattern.start_time);
    const { hours: endHours, minutes: endMinutes } = parseTime(pattern.end_time);

    const dayStart = startOfDay(toZonedTime(date, pattern.timezone));

    return {
      start: fromZonedTime(setMinutes(setHours(dayStart, startHours), startMinutes), pattern.timezone),
      end: fromZonedTime(setMinutes(setHours(dayStart, endHours), endMinutes), pattern.timezone),
      timezone: pattern.timezone,
    };
  });
}

/**
 * Check if a time slot conflicts with any busy period
 */
function conflictsWithBusy(slot: { start: Date; end: Date }, busySlots: BusySlot[]): boolean {
  return busySlots.some((busy) => {
    // Conflict if slot overlaps with busy period
    return slot.start < busy.end && slot.end > busy.start;
  });
}

/**
 * Generate available interview slots for an interviewer
 */
export function generateSlots(
  interviewerId: string,
  patterns: AvailabilityPattern[],
  overrides: AvailabilityOverride[],
  busySlots: BusySlot[],
  existingBookings: Array<{ starts_at: string; ends_at: string }>,
  config: BookingConfig,
  _candidateTimezone: string,
): TimeSlot[] {
  const slots: TimeSlot[] = [];
  const now = new Date();

  // Calculate date range
  const minStartTime = addMinutes(now, config.min_notice_hours * 60);
  const startDate = startOfDay(minStartTime);
  const endDate = addDays(startOfDay(now), config.max_days_ahead);

  // Convert existing bookings to busy slots
  const bookingBusySlots: BusySlot[] = existingBookings.map((b) => ({
    start: addMinutes(new Date(b.starts_at), -config.buffer_before_minutes),
    end: addMinutes(new Date(b.ends_at), config.buffer_after_minutes),
  }));

  const allBusySlots = [...busySlots, ...bookingBusySlots];

  // Iterate through each day
  const days = eachDayOfInterval({ start: startDate, end: endDate });

  for (const day of days) {
    const availableRanges = getAvailabilityForDate(day, patterns, overrides);

    for (const range of availableRanges) {
      // Generate slots within this availability range
      let slotStart = range.start;
      const totalSlotDuration = config.duration_minutes + config.buffer_after_minutes;

      while (addMinutes(slotStart, totalSlotDuration) <= range.end) {
        const slotEnd = addMinutes(slotStart, config.duration_minutes);
        const slotWithBuffer = {
          start: addMinutes(slotStart, -config.buffer_before_minutes),
          end: addMinutes(slotEnd, config.buffer_after_minutes),
        };

        // Check constraints
        const isAfterMinNotice = slotStart >= minStartTime;
        const noConflicts = !conflictsWithBusy(slotWithBuffer, allBusySlots);
        const bufferWithinAvailability = slotWithBuffer.start >= range.start && slotWithBuffer.end <= range.end;

        if (isAfterMinNotice && noConflicts && bufferWithinAvailability) {
          slots.push({
            start: slotStart,
            end: slotEnd,
            interviewerId,
          });
        }

        // Move to next potential slot
        slotStart = addMinutes(slotStart, 30); // 30-minute increments
      }
    }
  }

  return slots;
}

/**
 * Format slots for API response with candidate's timezone
 */
export function formatSlotsForTimezone(
  slots: TimeSlot[],
  timezone: string,
): Array<{
  start: string;
  end: string;
  startLocal: string;
  endLocal: string;
  interviewerId: string;
}> {
  return slots.map((slot) => {
    const startLocal = toZonedTime(slot.start, timezone);
    const endLocal = toZonedTime(slot.end, timezone);

    return {
      start: slot.start.toISOString(),
      end: slot.end.toISOString(),
      startLocal: format(startLocal, "yyyy-MM-dd'T'HH:mm:ss"),
      endLocal: format(endLocal, "yyyy-MM-dd'T'HH:mm:ss"),
      interviewerId: slot.interviewerId,
    };
  });
}

/**
 * Select best interviewer for a slot using round-robin
 */
export function selectInterviewer(
  slots: TimeSlot[],
  workloads: Array<{ interviewer_id: string; pending_interviews: number; last_assigned_at: string | null }>,
): string | null {
  if (slots.length === 0) return null;

  // Get unique interviewer IDs that have this slot available
  const availableInterviewerIds = [...new Set(slots.map((s) => s.interviewerId))];

  // Filter workloads to only available interviewers
  const availableWorkloads = workloads.filter((w) => availableInterviewerIds.includes(w.interviewer_id));

  if (availableWorkloads.length === 0) return null;

  // Sort by fewest pending interviews, then by longest since last assignment
  availableWorkloads.sort((a, b) => {
    if (a.pending_interviews !== b.pending_interviews) {
      return a.pending_interviews - b.pending_interviews;
    }
    // Null last_assigned_at means never assigned - prioritize these
    const aDate = a.last_assigned_at;
    const bDate = b.last_assigned_at;
    if (!aDate && bDate) return -1;
    if (aDate && !bDate) return 1;
    if (!aDate || !bDate) return 0;
    // Both have last_assigned_at at this point
    return new Date(aDate).getTime() - new Date(bDate).getTime();
  });

  return availableWorkloads[0].interviewer_id;
}
