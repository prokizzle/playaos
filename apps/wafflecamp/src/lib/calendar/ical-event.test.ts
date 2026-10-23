import { describe, expect, it } from "vitest";

import { generateGoogleCalendarUrl, generateICalEvent, generateICalFeed } from "./ical-event";

describe("generateICalEvent", () => {
  it("generates a valid iCal event", () => {
    const ics = generateICalEvent({
      uid: "booking-123",
      summary: "Interview: Jane Doe",
      description: "Applicant: Jane Doe\nEmail: jane@example.com",
      startUtc: new Date("2026-03-20T16:30:00Z"),
      endUtc: new Date("2026-03-20T17:15:00Z"),
    });

    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("BEGIN:VEVENT");
    expect(ics).toContain("UID:booking-123@wafflecamp.com");
    expect(ics).toContain("SUMMARY:Interview: Jane Doe");
    expect(ics).toContain("DTSTART:20260320T163000Z");
    expect(ics).toContain("DTEND:20260320T171500Z");
    expect(ics).toContain("DESCRIPTION:Applicant: Jane Doe\\nEmail: jane@example.com");
    expect(ics).toContain("END:VEVENT");
    expect(ics).toContain("END:VCALENDAR");
  });

  it("includes LOCATION when provided", () => {
    const ics = generateICalEvent({
      uid: "test-loc",
      summary: "Event with Location",
      description: "Somewhere",
      startUtc: new Date("2026-01-01T10:00:00Z"),
      endUtc: new Date("2026-01-01T11:00:00Z"),
      location: "123 Main St, Anytown",
    });
    expect(ics).toContain("LOCATION:123 Main St\\, Anytown");
  });

  it("folds lines longer than 75 characters per RFC 5545", () => {
    const longDescription = "A".repeat(200);
    const ics = generateICalEvent({
      uid: "fold-test",
      summary: "Short",
      description: longDescription,
      startUtc: new Date("2026-01-01T10:00:00Z"),
      endUtc: new Date("2026-01-01T11:00:00Z"),
    });
    // Each output line (including continuation) must be ≤75 octets
    for (const line of ics.split("\r\n")) {
      expect(line.length).toBeLessThanOrEqual(75);
    }
  });

  it("escapes special characters in text fields", () => {
    const ics = generateICalEvent({
      uid: "test",
      summary: "Meeting; with, backslash\\",
      description: "Line 1\nLine 2",
      startUtc: new Date("2026-01-01T00:00:00Z"),
      endUtc: new Date("2026-01-01T01:00:00Z"),
    });

    expect(ics).toContain("SUMMARY:Meeting\\; with\\, backslash\\\\");
    expect(ics).toContain("DESCRIPTION:Line 1\\nLine 2");
  });
});

describe("generateICalFeed", () => {
  it("generates a VCALENDAR with multiple VEVENTs", () => {
    const events = [
      {
        uid: "ev-1",
        summary: "Event One",
        description: "First event",
        startUtc: new Date("2026-03-01T10:00:00Z"),
        endUtc: new Date("2026-03-01T11:00:00Z"),
      },
      {
        uid: "ev-2",
        summary: "Event Two",
        description: "Second event",
        startUtc: new Date("2026-03-02T14:00:00Z"),
        endUtc: new Date("2026-03-02T15:00:00Z"),
      },
    ];

    const feed = generateICalFeed(events);
    expect(feed).toContain("BEGIN:VCALENDAR");
    expect(feed).toContain("X-WR-CALNAME:W&H Interviews");
    expect(feed).toContain("UID:ev-1@wafflecamp.com");
    expect(feed).toContain("UID:ev-2@wafflecamp.com");
    expect(feed).toContain("END:VCALENDAR");
    // Two events = two BEGIN:VEVENT
    expect(feed.match(/BEGIN:VEVENT/g)?.length).toBe(2);
  });

  it("generates an empty VCALENDAR for zero events", () => {
    const feed = generateICalFeed([]);
    expect(feed).toContain("BEGIN:VCALENDAR");
    expect(feed).toContain("END:VCALENDAR");
    expect(feed).not.toContain("BEGIN:VEVENT");
  });

  it("includes LOCATION in feed events when provided", () => {
    const feed = generateICalFeed([
      {
        uid: "loc-ev",
        summary: "Located Event",
        description: "With a location",
        startUtc: new Date("2026-03-01T10:00:00Z"),
        endUtc: new Date("2026-03-01T11:00:00Z"),
        location: "123 Camp Rd",
      },
    ]);
    expect(feed).toContain("LOCATION:123 Camp Rd");
  });
});

describe("generateGoogleCalendarUrl", () => {
  it("generates a valid Google Calendar URL", () => {
    const url = generateGoogleCalendarUrl({
      title: "Interview: Jane Doe",
      startUtc: new Date("2026-03-20T16:30:00Z"),
      endUtc: new Date("2026-03-20T17:15:00Z"),
      description: "Applicant: Jane Doe",
    });

    expect(url).toContain("calendar.google.com/calendar/r/eventedit");
    expect(url).toContain("text=Interview");
    expect(url).toContain("20260320T163000Z");
    expect(url).toContain("20260320T171500Z");
    expect(url).toContain("details=Applicant");
  });
});
