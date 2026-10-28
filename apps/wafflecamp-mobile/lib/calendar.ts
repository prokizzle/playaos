import type { Source } from 'expo-calendar';
import { Platform } from 'react-native';
import { logger } from '@/lib/logger';

type CalendarModule = typeof import('expo-calendar');

/**
 * Lazily import expo-calendar so the module doesn't crash at import time
 * if the native binary hasn't been rebuilt yet.
 * Returns null when the native ExpoCalendar module is missing (e.g. in Expo Go or simulator without dev client).
 */
export async function getCalendarModule(): Promise<CalendarModule | null> {
  try {
    return await import('expo-calendar');
  } catch (e) {
    logger.captureException(e, { context: 'calendar-load-module' });
    return null;
  }
}

/** True when the expo-calendar JS module loaded (native binary present). */
export async function isCalendarApiAvailable(): Promise<boolean> {
  return (await getCalendarModule()) !== null;
}

/**
 * Request calendar permission. Returns true if granted.
 * Handles errors silently -- never throws.
 */
export async function requestCalendarPermission(): Promise<boolean> {
  try {
    const Calendar = await getCalendarModule();
    if (!Calendar) return false;
    const { status } = await Calendar.requestCalendarPermissions();
    return status === 'granted';
  } catch (e) {
    logger.captureException(e, { context: 'calendar-permission' });
    return false;
  }
}

export async function hasCalendarPermission(): Promise<boolean> {
  try {
    const Calendar = await getCalendarModule();
    if (!Calendar) return false;
    const { status } = await Calendar.getCalendarPermissions();
    return status === 'granted';
  } catch (e) {
    logger.captureException(e, { context: 'calendar-has-permission' });
    return false;
  }
}

/**
 * Get or create an app-specific calendar.
 * @param title   Display title for the calendar (e.g. "Waffles & House Shifts")
 * @param name    Internal identifier (e.g. "wafflecamp-shifts")
 * Returns the calendar ID, or null if unavailable.
 */
export async function getOrCreateCalendar(title: string, name: string): Promise<string | null> {
  try {
    const Calendar = await getCalendarModule();
    if (!Calendar) return null;
    const calendars = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
    const existing = calendars.find((c) => c.title === title);
    if (existing) return existing.id;

    const defaultCalendarSource =
      Platform.OS === 'ios'
        ? (calendars.find((c) => c.source?.type === 'local')?.source ?? calendars[0]?.source)
        : { isLocalAccount: true, name: title, type: 'local' as const };

    if (!defaultCalendarSource) return null;

    const calendar = await Calendar.createCalendar({
      title,
      color: '#F59E0B',
      entityType: Calendar.EntityTypes.EVENT,
      source: defaultCalendarSource as Source,
      name,
      ownerAccount: 'wafflecamp',
      accessLevel: Calendar.CalendarAccessLevel.OWNER,
    });

    return calendar.id;
  } catch (e) {
    logger.captureException(e, { context: 'calendar-get-or-create' });
    return null;
  }
}

export async function findCalendarByTitle(title: string): Promise<string | null> {
  try {
    const Calendar = await getCalendarModule();
    if (!Calendar) return null;
    const calendars = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
    return calendars.find((c) => c.title === title)?.id ?? null;
  } catch (e) {
    logger.captureException(e, { context: 'calendar-find-by-title' });
    return null;
  }
}

/**
 * Create a calendar event on the given calendar.
 * Returns the event ID, or null on failure. Never throws.
 */
export async function createCalendarEvent(
  calendarId: string,
  options: {
    title: string;
    startDate: Date;
    endDate: Date;
    allDay?: boolean;
    notes?: string;
    alarms?: Array<{ relativeOffset: number }>;
    timeZone?: string;
  },
): Promise<string | null> {
  try {
    const Calendar = await getCalendarModule();
    if (!Calendar) return null;

    const calendar = await Calendar.ExpoCalendar.get(calendarId);
    const event = await calendar.createEvent({
      title: options.title,
      startDate: options.startDate,
      endDate: options.endDate,
      allDay: options.allDay,
      notes: options.notes,
      alarms: options.alarms,
      timeZone: options.timeZone ?? 'America/Los_Angeles',
    });

    return event.id;
  } catch (e) {
    logger.captureException(e, { context: 'calendar-create-event' });
    return null;
  }
}

/** Delete a calendar event by ID. Returns true when deleted. Never throws. */
export async function deleteCalendarEvent(eventId: string): Promise<boolean> {
  try {
    const Calendar = await getCalendarModule();
    if (!Calendar) return false;
    const event = await Calendar.ExpoCalendarEvent.get(eventId);
    await event.delete();
    return true;
  } catch (e) {
    logger.captureException(e, { context: 'calendar-delete-event', eventId });
    return false;
  }
}

export async function listCalendarEvents(
  calendarId: string,
  startDate: Date,
  endDate: Date,
): Promise<Array<{ id: string; notes: string | null }>> {
  try {
    const Calendar = await getCalendarModule();
    if (!Calendar) return [];
    const calendar = await Calendar.ExpoCalendar.get(calendarId);
    const events = await calendar.listEvents(startDate, endDate);
    return events.map((event) => ({ id: event.id, notes: event.notes ?? null }));
  } catch (e) {
    logger.captureException(e, { context: 'calendar-list-events', calendarId });
    return [];
  }
}
