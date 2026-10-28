const calendars = new Map<string, Record<string, unknown>>();
const events = new Map<string, Record<string, unknown>>();
let nextCalendarId = 1;
let nextEventId = 1;
let permissionStatus = 'granted';
let available = true;

export function __setPermissionStatus(status: string) {
  permissionStatus = status;
}

export function __setAvailable(value: boolean) {
  available = value;
}

export function __reset() {
  calendars.clear();
  events.clear();
  nextCalendarId = 1;
  nextEventId = 1;
  permissionStatus = 'granted';
  available = true;
}

export function __getEvents(): Map<string, Record<string, unknown>> {
  return events;
}

function ensureAvailable() {
  if (!available) {
    throw new Error('Calendar API is not available');
  }
}

class MockExpoCalendarEvent {
  id: string;
  calendarId: string;
  title: string;
  notes: string;
  alarms: Array<{ relativeOffset: number }>;
  startDate: Date;
  endDate: Date;
  allDay?: boolean;
  timeZone?: string;

  constructor(id: string, data: Record<string, unknown>) {
    this.id = id;
    this.calendarId = String(data.calendarId);
    this.title = String(data.title ?? '');
    this.notes = String(data.notes ?? '');
    this.alarms = (data.alarms as Array<{ relativeOffset: number }>) ?? [];
    this.startDate = data.startDate as Date;
    this.endDate = data.endDate as Date;
    this.allDay = data.allDay as boolean | undefined;
    this.timeZone = data.timeZone as string | undefined;
  }

  async delete(): Promise<void> {
    events.delete(this.id);
  }

  static async get(id: string): Promise<MockExpoCalendarEvent> {
    ensureAvailable();
    const event = events.get(id);
    if (!event) {
      throw new Error(`Event not found: ${id}`);
    }
    return new MockExpoCalendarEvent(id, event);
  }
}

class MockExpoCalendar {
  id: string;
  title: string;
  source?: { type?: string };

  constructor(id: string, data: Record<string, unknown>) {
    this.id = id;
    this.title = String(data.title ?? '');
    this.source = data.source as { type?: string } | undefined;
  }

  async listEvents(_startDate: Date, _endDate: Date): Promise<MockExpoCalendarEvent[]> {
    ensureAvailable();
    return Array.from(events.values())
      .filter((event) => event.calendarId === this.id)
      .map((event) => new MockExpoCalendarEvent(String(event.id), event));
  }

  async createEvent(details: Record<string, unknown>): Promise<MockExpoCalendarEvent> {
    ensureAvailable();
    const id = `evt-${nextEventId++}`;
    const event = { ...details, id, calendarId: this.id };
    events.set(id, event);
    return new MockExpoCalendarEvent(id, event);
  }

  static async get(id: string): Promise<MockExpoCalendar> {
    ensureAvailable();
    const calendar = calendars.get(id);
    if (!calendar) {
      throw new Error(`Calendar not found: ${id}`);
    }
    return new MockExpoCalendar(id, calendar);
  }
}

export async function getCalendars(_entityType?: string): Promise<MockExpoCalendar[]> {
  ensureAvailable();
  if (permissionStatus !== 'granted') {
    throw new Error('Calendar permission not granted');
  }
  return Array.from(calendars.entries()).map(
    ([id, calendar]) => new MockExpoCalendar(id, calendar),
  );
}

export async function createCalendar(details: Record<string, unknown>): Promise<MockExpoCalendar> {
  ensureAvailable();
  const id = `cal-${nextCalendarId++}`;
  const calendar = { ...details, id };
  calendars.set(id, calendar);
  return new MockExpoCalendar(id, calendar);
}

export async function requestCalendarPermissions() {
  ensureAvailable();
  return { status: permissionStatus };
}

export async function getCalendarPermissions() {
  ensureAvailable();
  return { status: permissionStatus };
}

export const ExpoCalendar = MockExpoCalendar;
export const ExpoCalendarEvent = MockExpoCalendarEvent;

export const EntityTypes = {
  EVENT: 'event',
  REMINDER: 'reminder',
} as const;

export const CalendarAccessLevel = {
  CONTRIBUTOR: 'contributor',
  EDITOR: 'editor',
  FREEBUSY: 'freebusy',
  NONE: 'none',
  OWNER: 'owner',
  READ: 'read',
  ROOT: 'root',
  SUPERUSER: 'superuser',
} as const;
