import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

function jsonResponse(body: unknown, init: { status?: number } = {}) {
  return new Response(JSON.stringify(body), { status: init.status ?? 200 });
}

describe("google calendar client", () => {
  beforeEach(() => {
    vi.spyOn(globalThis, "fetch").mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("getFreeBusy", () => {
    it("returns busy slots when calendar exists", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        jsonResponse({
          calendars: {
            "primary@group.calendar.google.com": {
              busy: [{ start: "2026-05-01T10:00:00Z", end: "2026-05-01T11:00:00Z" }],
            },
          },
        }),
      );

      const min = new Date("2026-05-01T00:00:00Z");
      const max = new Date("2026-05-02T00:00:00Z");
      const slots = await getFreeBusy("token", "primary@group.calendar.google.com", min, max);

      expect(slots).toHaveLength(1);
      expect(slots[0].start.toISOString()).toBe("2026-05-01T10:00:00.000Z");
      expect(slots[0].end.toISOString()).toBe("2026-05-01T11:00:00.000Z");
      expect(fetch).toHaveBeenCalledWith(
        "https://www.googleapis.com/calendar/v3/freeBusy",
        expect.objectContaining({
          method: "POST",
          body: expect.stringContaining("primary@group.calendar.google.com"),
        }),
      );
    });

    it("returns [] when calendar key missing in response", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse({ calendars: {} }));
      const slots = await getFreeBusy("t", "missing-cal", new Date(), new Date());
      expect(slots).toEqual([]);
    });

    it("throws when response not ok", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("nope", { status: 500 }));
      await expect(getFreeBusy("t", "cal", new Date(), new Date())).rejects.toThrow("FreeBusy query failed");
    });
  });

  describe("createCalendarEvent", () => {
    it("returns googleEventId and meet link from video entry point", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        jsonResponse({
          id: "evt-1",
          conferenceData: {
            entryPoints: [
              { entryPointType: "video", uri: "https://meet.google.com/abc-defg-hij" },
              { entryPointType: "phone", uri: "tel:+1" },
            ],
          },
        }),
      );

      const start = new Date("2026-06-01T15:00:00Z");
      const end = new Date("2026-06-01T16:00:00Z");
      const result = await createCalendarEvent("tok", "cal@example.com", {
        summary: "Interview",
        description: "Hi",
        start,
        end,
        attendeeEmail: "a@b.com",
        timeZone: "America/Los_Angeles",
      });

      expect(result).toEqual({ googleEventId: "evt-1", meetLink: "https://meet.google.com/abc-defg-hij" });
      expect(fetch).toHaveBeenCalledWith(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent("cal@example.com")}/events?conferenceDataVersion=1`,
        expect.objectContaining({ method: "POST" }),
      );
    });

    it("returns googleEventId without meet link when no video entry", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse({ id: "evt-plain", conferenceData: {} }));

      const result = await createCalendarEvent("tok", "cal@example.com", {
        summary: "Interview",
        description: "Hi",
        start: new Date("2026-06-01T15:00:00Z"),
        end: new Date("2026-06-01T16:00:00Z"),
        attendeeEmail: "a@b.com",
        timeZone: "UTC",
      });

      expect(result).toEqual({ googleEventId: "evt-plain", meetLink: undefined });
    });

    it("throws when API fails", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("bad", { status: 400 }));
      await expect(
        createCalendarEvent("t", "cal", {
          summary: "s",
          description: "d",
          start: new Date(),
          end: new Date(),
          attendeeEmail: "x@y.com",
          timeZone: "UTC",
        }),
      ).rejects.toThrow("Event creation failed");
    });
  });

  describe("cancelCalendarEvent", () => {
    it("resolves on 404", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(null, { status: 404 }));
      await expect(cancelCalendarEvent("t", "cal", "evt")).resolves.toBeUndefined();
    });

    it("throws on other errors", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("err", { status: 500 }));
      await expect(cancelCalendarEvent("t", "cal", "evt")).rejects.toThrow("Event cancellation failed");
    });
  });

  describe("createCalendar", () => {
    it("creates a calendar and returns id + summary", async () => {
      const mockResponse = { id: "cal-new-123@group.calendar.google.com", summary: "Waffles & House 2026" };
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse(mockResponse));

      const result = await createCalendar("fake-token", "Waffles & House 2026");

      expect(result).toEqual({ id: "cal-new-123@group.calendar.google.com", summary: "Waffles & House 2026" });
      expect(fetch).toHaveBeenCalledWith(
        "https://www.googleapis.com/calendar/v3/calendars",
        expect.objectContaining({
          method: "POST",
          headers: expect.objectContaining({ Authorization: "Bearer fake-token" }),
          body: JSON.stringify({ summary: "Waffles & House 2026" }),
        }),
      );
    });

    it("throws on API error", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("Unauthorized", { status: 401 }));

      await expect(createCalendar("bad-token", "Test")).rejects.toThrow("Calendar creation failed");
    });
  });

  describe("listCalendars", () => {
    it("maps items and defaults primary to false", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        jsonResponse({
          items: [
            { id: "a", summary: "A", primary: true },
            { id: "b", summary: "B" },
          ],
        }),
      );

      const list = await listCalendars("tok");
      expect(list).toEqual([
        { id: "a", summary: "A", primary: true },
        { id: "b", summary: "B", primary: false },
      ]);
    });

    it("returns empty when items missing", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse({}));
      expect(await listCalendars("t")).toEqual([]);
    });

    it("throws when not ok", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("x", { status: 403 }));
      await expect(listCalendars("t")).rejects.toThrow("Failed to list calendars");
    });
  });

  describe("listEvents", () => {
    it("maps timed and all-day events", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        jsonResponse({
          items: [
            {
              id: "e1",
              summary: "Timed",
              start: { dateTime: "2026-05-10T12:00:00Z" },
              end: { dateTime: "2026-05-10T13:00:00Z" },
              htmlLink: "https://cal.example/e1",
            },
            {
              id: "e2",
              summary: "All day",
              start: { date: "2026-05-11" },
              end: { date: "2026-05-12" },
            },
          ],
        }),
      );

      const events = await listEvents("t", "cal@example.com", new Date("2026-05-01"), new Date("2026-05-31"));
      expect(events).toHaveLength(2);
      expect(events[0]).toMatchObject({
        id: "e1",
        summary: "Timed",
        start: "2026-05-10T12:00:00Z",
        end: "2026-05-10T13:00:00Z",
        isAllDay: false,
        htmlLink: "https://cal.example/e1",
      });
      expect(events[1]).toMatchObject({
        id: "e2",
        summary: "All day",
        start: "2026-05-11",
        end: "2026-05-12",
        isAllDay: true,
      });
    });

    it("falls back to empty strings when start/end fields missing", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        jsonResponse({
          items: [
            {
              id: "e3",
              summary: "Weird",
              start: {},
              end: {},
            },
          ],
        }),
      );
      const events = await listEvents("t", "cal@example.com", new Date(), new Date());
      expect(events[0]).toMatchObject({ start: "", end: "", isAllDay: true });
    });

    it("throws when list fails", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("no", { status: 500 }));
      await expect(listEvents("t", "c", new Date(), new Date())).rejects.toThrow("Failed to list events");
    });
  });

  describe("updateCalendarEvent", () => {
    it("PATCHes only provided fields with default timezone", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(null, { status: 200 }));
      const start = new Date("2026-07-01T18:00:00Z");
      const end = new Date("2026-07-01T19:00:00Z");
      await updateCalendarEvent("tok", "cal@example.com", "evt-1", {
        summary: "New title",
        start,
        end,
      });

      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining("/events/evt-1"),
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({
            summary: "New title",
            start: { dateTime: start.toISOString(), timeZone: "America/Los_Angeles" },
            end: { dateTime: end.toISOString(), timeZone: "America/Los_Angeles" },
          }),
        }),
      );
    });

    it("PATCHes description and location without schedule fields", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(null, { status: 200 }));
      await updateCalendarEvent("tok", "cal@example.com", "evt-1", {
        description: "Notes",
        location: "Gate",
      });
      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining("/events/evt-1"),
        expect.objectContaining({
          body: JSON.stringify({ description: "Notes", location: "Gate" }),
        }),
      );
    });

    it("PATCHes start/end with explicit time zone", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(null, { status: 200 }));
      const start = new Date("2026-07-01T18:00:00Z");
      const end = new Date("2026-07-01T19:00:00Z");
      await updateCalendarEvent("tok", "cal@example.com", "evt-2", {
        start,
        end,
        timeZone: "America/New_York",
      });
      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining("/events/evt-2"),
        expect.objectContaining({
          body: JSON.stringify({
            start: { dateTime: start.toISOString(), timeZone: "America/New_York" },
            end: { dateTime: end.toISOString(), timeZone: "America/New_York" },
          }),
        }),
      );
    });

    it("throws on failure", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("x", { status: 400 }));
      await expect(updateCalendarEvent("t", "c", "e", { summary: "only" })).rejects.toThrow("Event update failed");
    });
  });

  describe("createCampEvent", () => {
    it("creates timed event with default timezone", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse({ id: "camp-evt", htmlLink: "https://g.co/e" }));
      const start = new Date("2026-08-01T20:00:00Z");
      const end = new Date("2026-08-01T21:00:00Z");
      const out = await createCampEvent("tok", "cal@example.com", { summary: "Campfire", start, end });
      expect(out).toEqual({ googleEventId: "camp-evt", htmlLink: "https://g.co/e" });
    });

    it("uses all-day date objects when allDay true", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse({ id: "all-day" }));
      const start = new Date("2026-09-01T12:00:00Z");
      const end = new Date("2026-09-02T12:00:00Z");
      await createCampEvent("tok", "cal@example.com", { summary: "Burn", start, end, allDay: true });

      expect(fetch).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          body: expect.stringContaining('"start":{"date":"2026-09-01"}'),
        }),
      );
    });

    it("throws when creation fails", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("fail", { status: 502 }));
      await expect(createCampEvent("t", "c", { summary: "x", start: new Date(), end: new Date() })).rejects.toThrow(
        "Camp event creation failed",
      );
    });
  });
});
