import {
  createCalendarEvent,
  deleteCalendarEvent,
  findCalendarByTitle,
  getOrCreateCalendar,
  hasCalendarPermission,
  isCalendarApiAvailable,
  listCalendarEvents,
  requestCalendarPermission,
} from '@/lib/calendar';
import { logger } from '@/lib/logger';
import type { ShiftType } from '@/types/shifts';

const CALENDAR_TITLE = 'Waffles & House Shifts';
const CALENDAR_NAME = 'wafflecamp-shifts';

/** Prefix for event notes to identify our events during sync. */
const EVENT_NOTE_PREFIX = 'wafflecamp-shift:';

type ShiftLike = {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  type?: string | ShiftType | { name: string };
};

function getShiftTypeName(type: ShiftLike['type']): string {
  if (!type) return 'Shift';
  if (typeof type === 'string') return type;
  if ('name' in type) return type.name;
  return 'Shift';
}

/** Build a Date from "YYYY-MM-DD" + "HH:MM". */
function buildDate(dateStr: string, timeStr: string): Date {
  return new Date(`${dateStr}T${timeStr}:00`);
}

// Re-export requestCalendarPermission from shared calendar module
export { requestCalendarPermission } from '@/lib/calendar';

/**
 * Create a calendar event for a shift with two alarms:
 * - 30 minutes before start
 * - At shift start time
 *
 * Returns the event ID if created, or null if skipped/failed.
 * Skips events with start times in the past. Never throws.
 */
export async function createShiftEvent(shift: ShiftLike): Promise<string | null> {
  try {
    const startDate = buildDate(shift.date, shift.startTime);
    if (startDate <= new Date()) return null;

    const endDate = buildDate(shift.date, shift.endTime);
    const typeName = getShiftTypeName(shift.type);

    const calendarId = await getOrCreateCalendar(CALENDAR_TITLE, CALENDAR_NAME);
    if (!calendarId) return null;

    const eventId = await createCalendarEvent(calendarId, {
      title: `${typeName} — Waffles & House`,
      startDate,
      endDate,
      notes: `${EVENT_NOTE_PREFIX}${shift.id}`,
      alarms: [{ relativeOffset: -30 }, { relativeOffset: 0 }],
      timeZone: 'America/Los_Angeles',
    });

    if (eventId) {
      logger.info('Shift calendar event created', { shiftId: shift.id, eventId });
    }
    return eventId;
  } catch (e) {
    logger.captureException(e, { context: 'shift-calendar-create', shiftId: shift.id });
    return null;
  }
}

/**
 * Delete a calendar event by event ID. Never throws.
 */
export async function deleteShiftEvent(eventId: string): Promise<void> {
  try {
    const deleted = await deleteCalendarEvent(eventId);
    if (deleted) {
      logger.info('Shift calendar event deleted', { eventId });
    }
  } catch (e) {
    logger.captureException(e, { context: 'shift-calendar-delete', eventId });
  }
}

/**
 * Get all our shift events from the app calendar in a date range.
 * Returns a map of shiftId → eventId.
 */
async function getShiftEventMap(
  calendarId: string,
  startDate: Date,
  endDate: Date,
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const events = await listCalendarEvents(calendarId, startDate, endDate);
  for (const event of events) {
    if (event.notes?.startsWith(EVENT_NOTE_PREFIX)) {
      const shiftId = event.notes.slice(EVENT_NOTE_PREFIX.length);
      map.set(shiftId, event.id);
    }
  }
  return map;
}

/**
 * Reconcile calendar events with the current set of shifts.
 * - Creates events for shifts that are missing
 * - Deletes events for shifts the user is no longer signed up for
 *
 * Never throws. No-ops when calendar permission is not granted.
 */
export async function syncShiftEvents(currentShifts: ShiftLike[]): Promise<void> {
  try {
    if (!(await hasCalendarPermission())) return;

    const calendarId = await getOrCreateCalendar(CALENDAR_TITLE, CALENDAR_NAME);
    if (!calendarId) return;

    const now = new Date();
    const sixMonthsOut = new Date(now);
    sixMonthsOut.setMonth(sixMonthsOut.getMonth() + 6);

    const existingMap = await getShiftEventMap(calendarId, now, sixMonthsOut);
    const currentShiftIds = new Set(currentShifts.map((s) => s.id));

    // Delete stale events (shift no longer in current list)
    for (const [shiftId, eventId] of existingMap) {
      if (!currentShiftIds.has(shiftId)) {
        await deleteShiftEvent(eventId);
      }
    }

    // Create missing events
    for (const shift of currentShifts) {
      if (!existingMap.has(shift.id)) {
        const startDate = buildDate(shift.date, shift.startTime);
        if (startDate > now) {
          await createShiftEvent(shift);
        }
      }
    }
  } catch (e) {
    logger.captureException(e, { context: 'shift-calendar-sync' });
  }
}

function hasUpcomingShifts(shifts: ShiftLike[]): boolean {
  const now = new Date();
  return shifts.some((shift) => buildDate(shift.date, shift.startTime) > now);
}

/**
 * Request calendar access when needed, then sync admin-assigned shifts.
 * Skips the permission prompt when there are no upcoming shifts to add.
 * Never throws.
 */
export async function syncShiftEventsWithPermission(currentShifts: ShiftLike[]): Promise<void> {
  try {
    if (!(await isCalendarApiAvailable())) return;

    if (!(await hasCalendarPermission())) {
      if (!hasUpcomingShifts(currentShifts)) return;
      const granted = await requestCalendarPermission();
      if (!granted) return;
    }

    await syncShiftEvents(currentShifts);
  } catch (e) {
    logger.captureException(e, { context: 'shift-calendar-sync-with-permission' });
  }
}

/**
 * Find and delete the calendar event for a specific shift ID.
 * Looks up the event by the note prefix. Never throws.
 */
export async function deleteShiftEventByShiftId(shiftId: string): Promise<void> {
  try {
    if (!(await hasCalendarPermission())) return;

    const calendarId = await findCalendarByTitle(CALENDAR_TITLE);
    if (!calendarId) return;

    const now = new Date();
    const sixMonthsOut = new Date(now);
    sixMonthsOut.setMonth(sixMonthsOut.getMonth() + 6);

    const existingMap = await getShiftEventMap(calendarId, now, sixMonthsOut);
    const eventId = existingMap.get(shiftId);
    if (eventId) {
      await deleteShiftEvent(eventId);
    }
  } catch (e) {
    logger.captureException(e, { context: 'shift-calendar-delete-by-shift', shiftId });
  }
}

/**
 * Delete all shift events from the app calendar.
 * Used on sign-out or when shift_reminders preference is disabled.
 * Never throws.
 */
export async function deleteAllShiftEvents(): Promise<void> {
  try {
    if (!(await hasCalendarPermission())) return;

    const calendarId = await findCalendarByTitle(CALENDAR_TITLE);
    if (!calendarId) return;

    const now = new Date();
    const sixMonthsOut = new Date(now);
    sixMonthsOut.setMonth(sixMonthsOut.getMonth() + 6);

    const existingMap = await getShiftEventMap(calendarId, now, sixMonthsOut);
    for (const eventId of existingMap.values()) {
      await deleteShiftEvent(eventId);
    }
  } catch (e) {
    logger.captureException(e, { context: 'shift-calendar-delete-all' });
  }
}
