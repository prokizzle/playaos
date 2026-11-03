// Google Calendar API client

import { parseISO } from "date-fns";

interface CalendarEvent {
  id: string;
  summary: string;
  description?: string;
  location?: string;
  start: { dateTime?: string; date?: string; timeZone?: string };
  end: { dateTime?: string; date?: string; timeZone?: string };
  attendees?: Array<{ email: string; responseStatus?: string }>;
  conferenceData?: {
    createRequest?: { requestId: string };
    entryPoints?: Array<{ entryPointType: string; uri: string }>;
  };
  htmlLink?: string;
}

export interface GoogleCalendar {
  id: string;
  summary: string;
  primary?: boolean;
}

export interface GoogleCalendarEvent {
  id: string;
  summary: string;
  description?: string;
  location?: string;
  start: string; // ISO datetime or date
  end: string;
  htmlLink?: string;
  isAllDay: boolean;
}

interface FreeBusyResponse {
  calendars: {
    [calendarId: string]: {
      busy: Array<{ start: string; end: string }>;
    };
  };
}

export interface BusySlot {
  start: Date;
  end: Date;
}

/**
 * Query Google Calendar FreeBusy API to get busy times
 */
export async function getFreeBusy(
  accessToken: string,
  calendarId: string,
  timeMin: Date,
  timeMax: Date,
): Promise<BusySlot[]> {
  const response = await fetch("https://www.googleapis.com/calendar/v3/freeBusy", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      timeMin: timeMin.toISOString(),
      timeMax: timeMax.toISOString(),
      items: [{ id: calendarId }],
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`FreeBusy query failed: ${error}`);
  }

  const data: FreeBusyResponse = await response.json();
  const calendar = data.calendars[calendarId];

  if (!calendar) {
    return [];
  }

  return calendar.busy.map((slot) => ({
    start: parseISO(slot.start),
    end: parseISO(slot.end),
  }));
}

/**
 * Create a calendar event for an interview
 */
export async function createCalendarEvent(
  accessToken: string,
  calendarId: string,
  event: {
    summary: string;
    description: string;
    start: Date;
    end: Date;
    attendeeEmail: string;
    timeZone: string;
  },
): Promise<{ googleEventId: string; meetLink?: string }> {
  const response = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?conferenceDataVersion=1`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        summary: event.summary,
        description: event.description,
        start: {
          dateTime: event.start.toISOString(),
          timeZone: event.timeZone,
        },
        end: {
          dateTime: event.end.toISOString(),
          timeZone: event.timeZone,
        },
        attendees: [{ email: event.attendeeEmail }],
        conferenceData: {
          createRequest: {
            requestId: `interview-${Date.now()}`,
            conferenceSolutionKey: { type: "hangoutsMeet" },
          },
        },
        reminders: {
          useDefault: false,
          overrides: [
            { method: "email", minutes: 60 },
            { method: "popup", minutes: 15 },
          ],
        },
      }),
    },
  );

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Event creation failed: ${error}`);
  }

  const createdEvent: CalendarEvent = await response.json();
  const meetLink = createdEvent.conferenceData?.entryPoints?.find((ep) => ep.entryPointType === "video")?.uri;

  return {
    googleEventId: createdEvent.id,
    meetLink,
  };
}

/**
 * Cancel (delete) a calendar event
 */
export async function cancelCalendarEvent(
  accessToken: string,
  calendarId: string,
  googleEventId: string,
): Promise<void> {
  const response = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(googleEventId)}`,
    {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  );

  // 404 is ok - event might already be deleted
  if (!response.ok && response.status !== 404) {
    const error = await response.text();
    throw new Error(`Event cancellation failed: ${error}`);
  }
}

/**
 * Create a new Google Calendar and return its ID and name.
 */
export async function createCalendar(accessToken: string, summary: string): Promise<{ id: string; summary: string }> {
  const response = await fetch("https://www.googleapis.com/calendar/v3/calendars", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ summary }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Calendar creation failed: ${error}`);
  }

  const data: { id: string; summary: string } = await response.json();
  return { id: data.id, summary: data.summary };
}

/**
 * List the user's writable Google Calendars.
 */
export async function listCalendars(accessToken: string): Promise<GoogleCalendar[]> {
  const response = await fetch("https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=writer", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Failed to list calendars: ${error}`);
  }

  const data = await response.json();
  return (data.items ?? []).map((cal: { id: string; summary: string; primary?: boolean }) => ({
    id: cal.id,
    summary: cal.summary,
    primary: cal.primary ?? false,
  }));
}

/**
 * List events on a calendar within a date range.
 */
export async function listEvents(
  accessToken: string,
  calendarId: string,
  timeMin: Date,
  timeMax: Date,
): Promise<GoogleCalendarEvent[]> {
  const params = new URLSearchParams({
    timeMin: timeMin.toISOString(),
    timeMax: timeMax.toISOString(),
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "100",
  });

  const response = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?${params}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Failed to list events: ${error}`);
  }

  const data = await response.json();
  return (data.items ?? []).map((evt: CalendarEvent) => ({
    id: evt.id,
    summary: evt.summary,
    description: evt.description,
    location: evt.location,
    start: evt.start.dateTime ?? evt.start.date ?? "",
    end: evt.end.dateTime ?? evt.end.date ?? "",
    htmlLink: evt.htmlLink,
    isAllDay: !evt.start.dateTime,
  }));
}

/**
 * Update an existing calendar event.
 */
export async function updateCalendarEvent(
  accessToken: string,
  calendarId: string,
  googleEventId: string,
  event: {
    summary?: string;
    description?: string;
    location?: string;
    start?: Date;
    end?: Date;
    timeZone?: string;
  },
): Promise<void> {
  const body: Record<string, unknown> = {};
  if (event.summary !== undefined) body.summary = event.summary;
  if (event.description !== undefined) body.description = event.description;
  if (event.location !== undefined) body.location = event.location;
  if (event.start) {
    body.start = { dateTime: event.start.toISOString(), timeZone: event.timeZone ?? "America/Los_Angeles" };
  }
  if (event.end) {
    body.end = { dateTime: event.end.toISOString(), timeZone: event.timeZone ?? "America/Los_Angeles" };
  }

  const response = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(googleEventId)}`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    },
  );

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Event update failed: ${error}`);
  }
}

/**
 * Create a general camp event (no Google Meet, no attendees).
 */
export async function createCampEvent(
  accessToken: string,
  calendarId: string,
  event: {
    summary: string;
    description?: string;
    location?: string;
    start: Date;
    end: Date;
    timeZone?: string;
    allDay?: boolean;
  },
): Promise<{ googleEventId: string; htmlLink?: string }> {
  const tz = event.timeZone ?? "America/Los_Angeles";
  // For all-day events, Google Calendar requires `YYYY-MM-DD` in the calendar's
  // local date — not the UTC date. Date.toISOString() returns UTC, which can
  // shift the date when local-time crosses midnight in UTC. Use local Y/M/D.
  const fmtLocalDate = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const startObj = event.allDay
    ? { date: fmtLocalDate(event.start) }
    : { dateTime: event.start.toISOString(), timeZone: tz };
  const endObj = event.allDay ? { date: fmtLocalDate(event.end) } : { dateTime: event.end.toISOString(), timeZone: tz };

  const response = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        summary: event.summary,
        description: event.description,
        location: event.location,
        start: startObj,
        end: endObj,
      }),
    },
  );

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Camp event creation failed: ${error}`);
  }

  const created: CalendarEvent = await response.json();
  return { googleEventId: created.id, htmlLink: created.htmlLink };
}
