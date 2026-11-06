import { describe, expect, it } from "vitest";

import { formatEventDates, formatEventTimestamp } from "./event-format";

describe("formatEventDates", () => {
  it("formats a range without shifting calendar dates by a zone", () => {
    expect(formatEventDates("2026-08-20", "2026-08-24")).toBe("Aug 20, 2026 – Aug 24, 2026");
  });

  it("collapses a single day and handles missing dates", () => {
    expect(formatEventDates("2026-08-20", "2026-08-20")).toBe("Aug 20, 2026");
    expect(formatEventDates(null, "2026-08-24")).toBe("Aug 24, 2026");
    expect(formatEventDates(null, null)).toBe("Dates not set");
  });
});

describe("formatEventTimestamp", () => {
  it("formats in the event's time zone with the zone name", () => {
    expect(formatEventTimestamp("2026-08-01T07:00:00.000Z", "America/Los_Angeles")).toMatch(
      /^Aug 1, 2026, 12:00\s?AM PDT$/,
    );
  });

  it("falls back to UTC for a missing or unknown zone", () => {
    expect(formatEventTimestamp("2026-08-01T07:00:00.000Z", null)).toMatch(/^Aug 1, 2026, 7:00\s?AM UTC$/);
    expect(formatEventTimestamp("2026-08-01T07:00:00.000Z", "Not/AZone")).toMatch(/UTC$/);
  });

  it("reports an unparseable timestamp", () => {
    expect(formatEventTimestamp("nope", "UTC")).toBe("Unknown time");
  });
});
