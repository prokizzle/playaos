import { describe, expect, it } from "vitest";

import { type CalendarEvent, generateICS } from "./ical";

describe("generateICS", () => {
  it("generates valid iCalendar structure", () => {
    const events: CalendarEvent[] = [
      {
        uid: "shift-123-user-456@waffles.camp",
        summary: "Waffle Service — Waffles Camp",
        date: "2026-08-25",
        startTime: "09:00",
        endTime: "12:00",
      },
    ];

    const ics = generateICS(events);

    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("END:VCALENDAR");
    expect(ics).toContain("VERSION:2.0");
    expect(ics).toContain("METHOD:PUBLISH");
    expect(ics).toContain("BEGIN:VEVENT");
    expect(ics).toContain("END:VEVENT");
    expect(ics).toContain("UID:shift-123-user-456@waffles.camp");
    expect(ics).toContain("SUMMARY:Waffle Service — Waffles Camp");
    expect(ics).toContain("DTSTART;TZID=America/Los_Angeles:20260825T090000");
    expect(ics).toContain("DTEND;TZID=America/Los_Angeles:20260825T120000");
    expect(ics).toContain("STATUS:CONFIRMED");
  });

  it("includes optional description and location", () => {
    const events: CalendarEvent[] = [
      {
        uid: "test@waffles.camp",
        summary: "Test Shift",
        date: "2026-08-26",
        startTime: "14:00",
        endTime: "17:00",
        description: "Dinner prep shift",
        location: "Waffles & House, Black Rock City",
      },
    ];

    const ics = generateICS(events);

    expect(ics).toContain("DESCRIPTION:Dinner prep shift");
    expect(ics).toContain("LOCATION:Waffles & House\\, Black Rock City");
  });

  it("handles multiple events in single calendar", () => {
    const events: CalendarEvent[] = [
      {
        uid: "shift-1@waffles.camp",
        summary: "Waffle Service",
        date: "2026-08-25",
        startTime: "09:00",
        endTime: "12:00",
      },
      {
        uid: "shift-2@waffles.camp",
        summary: "Dinner Prep",
        date: "2026-08-26",
        startTime: "14:00",
        endTime: "17:00",
      },
    ];

    const ics = generateICS(events);

    // Should have exactly one VCALENDAR wrapper
    expect(ics.match(/BEGIN:VCALENDAR/g)).toHaveLength(1);
    expect(ics.match(/END:VCALENDAR/g)).toHaveLength(1);

    // Should have two VEVENTs
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(ics.match(/END:VEVENT/g)).toHaveLength(2);

    expect(ics).toContain("UID:shift-1@waffles.camp");
    expect(ics).toContain("UID:shift-2@waffles.camp");
  });

  it("escapes special characters in text fields", () => {
    const events: CalendarEvent[] = [
      {
        uid: "test@waffles.camp",
        summary: "Waffle Service, Morning",
        date: "2026-08-25",
        startTime: "09:00",
        endTime: "12:00",
        description: "Line 1\nLine 2; with semicolon",
      },
    ];

    const ics = generateICS(events);

    expect(ics).toContain("SUMMARY:Waffle Service\\, Morning");
    expect(ics).toContain("DESCRIPTION:Line 1\\nLine 2\\; with semicolon");
  });

  it("uses CRLF line endings per RFC 5545", () => {
    const events: CalendarEvent[] = [
      {
        uid: "test@waffles.camp",
        summary: "Test",
        date: "2026-08-25",
        startTime: "09:00",
        endTime: "12:00",
      },
    ];

    const ics = generateICS(events);

    // All lines should be separated by \r\n
    expect(ics).toContain("\r\n");
    // Should not have bare \n (outside of escaped text)
    const withoutEscaped = ics.replace(/\\n/g, "");
    const lines = withoutEscaped.split("\r\n");
    expect(lines.length).toBeGreaterThan(5);
  });
});
