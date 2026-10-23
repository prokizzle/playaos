import { describe, expect, it, vi } from "vitest";

import {
  cancelCalendarEvent,
  createCalendar,
  createCalendarEvent,
  createCampEvent,
  getFreeBusy,
  listCalendars,
  listEvents,
  updateCalendarEvent,
} from "./calendar";

const ACCESS_TOKEN = "test-access-token";

function mockFetch(ok: boolean, data: unknown) {
  return vi.fn().mockResolvedValue({ ok, json: async () => data, text: async () => JSON.stringify(data) });
}

describe("createCalendar", () => {
  it("posts to the Calendars API and returns id + summary", async () => {
    const mockFn = mockFetch(true, { id: "cal-abc@google.com", summary: "Waffles & House" });
    vi.stubGlobal("fetch", mockFn);

    const result = await createCalendar(ACCESS_TOKEN, "Waffles & House");

    expect(mockFn).toHaveBeenCalledWith(
      "https://www.googleapis.com/calendar/v3/calendars",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ Authorization: `Bearer ${ACCESS_TOKEN}` }),
        body: JSON.stringify({ summary: "Waffles & House" }),
      }),
    );
    expect(result).toEqual({ id: "cal-abc@google.com", summary: "Waffles & House" });
  });

  it("throws when the API responds with an error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, text: async () => "403 Forbidden" }));
    await expect(createCalendar("bad-token", "Test")).rejects.toThrow("Calendar creation failed");
  });
});

describe("Google Calendar API helpers", () => {
  it("queries free/busy slots and maps them to dates", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        calendars: {
          "cal-1": {
            busy: [{ start: "2026-08-20T10:00:00.000Z", end: "2026-08-20T11:00:00.000Z" }],
          },
        },
      }),
    });
    vi.stubGlobal("fetch", mockFetch);

    const slots = await getFreeBusy(
      "token",
      "cal-1",
      new Date("2026-08-20T00:00:00.000Z"),
      new Date("2026-08-21T00:00:00.000Z"),
    );

    expect(slots).toEqual([{ start: new Date("2026-08-20T10:00:00.000Z"), end: new Date("2026-08-20T11:00:00.000Z") }]);
    expect(JSON.parse(mockFetch.mock.calls[0]?.[1]?.body as string)).toMatchObject({
      items: [{ id: "cal-1" }],
      timeMin: "2026-08-20T00:00:00.000Z",
      timeMax: "2026-08-21T00:00:00.000Z",
    });
  });

  it("returns no free/busy slots when the calendar is absent from the response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ calendars: {} }) }));

    await expect(getFreeBusy("token", "missing", new Date(), new Date())).resolves.toEqual([]);
  });

  it("creates interview events with attendee, timezone, reminders, and Meet request", async () => {
    vi.spyOn(Date, "now").mockReturnValue(12345);
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        id: "event-1",
        conferenceData: { entryPoints: [{ entryPointType: "video", uri: "https://meet.example.com/abc" }] },
      }),
    });
    vi.stubGlobal("fetch", mockFetch);

    await expect(
      createCalendarEvent("token", "cal/1", {
        summary: "Interview",
        description: "Applicant interview",
        start: new Date("2026-08-20T10:00:00.000Z"),
        end: new Date("2026-08-20T10:30:00.000Z"),
        attendeeEmail: "applicant@example.com",
        timeZone: "America/Los_Angeles",
      }),
    ).resolves.toEqual({ eventId: "event-1", meetLink: "https://meet.example.com/abc" });

    const body = JSON.parse(mockFetch.mock.calls[0]?.[1]?.body as string);
    expect(mockFetch.mock.calls[0]?.[0]).toContain("cal%2F1/events?conferenceDataVersion=1");
    expect(body).toMatchObject({
      summary: "Interview",
      attendees: [{ email: "applicant@example.com" }],
      start: { dateTime: "2026-08-20T10:00:00.000Z", timeZone: "America/Los_Angeles" },
      conferenceData: {
        createRequest: {
          requestId: "interview-12345",
          conferenceSolutionKey: { type: "hangoutsMeet" },
        },
      },
    });
  });

  it("cancels events and treats 404 as already deleted", async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, status: 204, text: async () => "" })
      .mockResolvedValueOnce({ ok: false, status: 404, text: async () => "not found" });
    vi.stubGlobal("fetch", mockFetch);

    await expect(cancelCalendarEvent("token", "cal-1", "event-1")).resolves.toBeUndefined();
    await expect(cancelCalendarEvent("token", "cal-1", "event-1")).resolves.toBeUndefined();
  });

  it("lists writable calendars and defaults primary to false", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          items: [
            { id: "primary", summary: "Primary", primary: true },
            { id: "camp", summary: "Camp" },
          ],
        }),
      }),
    );

    await expect(listCalendars("token")).resolves.toEqual([
      { id: "primary", summary: "Primary", primary: true },
      { id: "camp", summary: "Camp", primary: false },
    ]);
  });

  it("lists timed and all-day events in a date range", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          items: [
            {
              id: "timed",
              summary: "Timed",
              description: "Timed event",
              location: "Camp",
              start: { dateTime: "2026-08-20T10:00:00.000Z" },
              end: { dateTime: "2026-08-20T11:00:00.000Z" },
              htmlLink: "https://calendar.example/timed",
            },
            {
              id: "all-day",
              summary: "All day",
              start: { date: "2026-08-21" },
              end: { date: "2026-08-22" },
            },
          ],
        }),
      }),
    );

    await expect(
      listEvents("token", "camp", new Date("2026-08-20T00:00:00.000Z"), new Date("2026-08-22T00:00:00.000Z")),
    ).resolves.toEqual([
      {
        id: "timed",
        summary: "Timed",
        description: "Timed event",
        location: "Camp",
        start: "2026-08-20T10:00:00.000Z",
        end: "2026-08-20T11:00:00.000Z",
        htmlLink: "https://calendar.example/timed",
        isAllDay: false,
      },
      {
        id: "all-day",
        summary: "All day",
        description: undefined,
        location: undefined,
        start: "2026-08-21",
        end: "2026-08-22",
        htmlLink: undefined,
        isAllDay: true,
      },
    ]);
  });

  it("updates existing events with only provided fields and default timezone", async () => {
    const mockFetch = vi.fn().mockResolvedValue({ ok: true, text: async () => "" });
    vi.stubGlobal("fetch", mockFetch);

    await updateCalendarEvent("token", "camp", "event-1", {
      summary: "Updated",
      start: new Date("2026-08-20T10:00:00.000Z"),
      end: new Date("2026-08-20T11:00:00.000Z"),
    });

    expect(mockFetch.mock.calls[0]?.[1]).toMatchObject({ method: "PATCH" });
    expect(JSON.parse(mockFetch.mock.calls[0]?.[1]?.body as string)).toEqual({
      summary: "Updated",
      start: { dateTime: "2026-08-20T10:00:00.000Z", timeZone: "America/Los_Angeles" },
      end: { dateTime: "2026-08-20T11:00:00.000Z", timeZone: "America/Los_Angeles" },
    });
  });

  it("creates timed and all-day camp events", async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "timed", htmlLink: "https://calendar/timed" }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "all-day" }) });
    vi.stubGlobal("fetch", mockFetch);

    await expect(
      createCampEvent("token", "camp", {
        summary: "Kitchen",
        description: "Briefing",
        location: "Camp",
        start: new Date("2026-08-20T10:00:00.000Z"),
        end: new Date("2026-08-20T11:00:00.000Z"),
      }),
    ).resolves.toEqual({ eventId: "timed", htmlLink: "https://calendar/timed" });
    await expect(
      createCampEvent("token", "camp", {
        summary: "Burn",
        start: new Date(2026, 7, 21),
        end: new Date(2026, 7, 22),
        allDay: true,
      }),
    ).resolves.toEqual({ eventId: "all-day", htmlLink: undefined });

    expect(JSON.parse(mockFetch.mock.calls[0]?.[1]?.body as string).start).toEqual({
      dateTime: "2026-08-20T10:00:00.000Z",
      timeZone: "America/Los_Angeles",
    });
    expect(JSON.parse(mockFetch.mock.calls[1]?.[1]?.body as string).start).toEqual({ date: "2026-08-21" });
  });

  it("throws response text when Calendar API helpers fail", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 500, text: async () => "boom" }));

    await expect(getFreeBusy("token", "camp", new Date(), new Date())).rejects.toThrow("FreeBusy query failed: boom");
    await expect(
      createCalendarEvent("token", "camp", {
        summary: "Interview",
        description: "Desc",
        start: new Date(),
        end: new Date(),
        attendeeEmail: "a@example.com",
        timeZone: "UTC",
      }),
    ).rejects.toThrow("Event creation failed: boom");
    await expect(cancelCalendarEvent("token", "camp", "event")).rejects.toThrow("Event cancellation failed: boom");
    await expect(listCalendars("token")).rejects.toThrow("Failed to list calendars: boom");
    await expect(listEvents("token", "camp", new Date(), new Date())).rejects.toThrow("Failed to list events: boom");
    await expect(updateCalendarEvent("token", "camp", "event", { summary: "x" })).rejects.toThrow(
      "Event update failed: boom",
    );
    await expect(
      createCampEvent("token", "camp", { summary: "Camp", start: new Date(), end: new Date() }),
    ).rejects.toThrow("Camp event creation failed: boom");
  });
});
