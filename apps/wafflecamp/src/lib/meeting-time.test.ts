import { describe, expect, it } from "vitest";

import {
  formatMeetingDateShort,
  formatMeetingDateTime,
  formatMeetingRange,
  pacificDateTimeToUtcIso,
} from "./meeting-time";

describe("pacificDateTimeToUtcIso", () => {
  it("interprets a naive datetime-local as Pacific and returns the UTC instant (PDT, summer)", () => {
    // 11:00 AM PDT (UTC-7) on Aug 2 → 18:00 UTC.
    expect(pacificDateTimeToUtcIso("2026-08-02T11:00")).toBe("2026-08-02T18:00:00.000Z");
  });

  it("handles standard time (PST, UTC-8, winter)", () => {
    // 9:00 AM PST on Jan 15 → 17:00 UTC.
    expect(pacificDateTimeToUtcIso("2026-01-15T09:00")).toBe("2026-01-15T17:00:00.000Z");
  });
});

describe("formatMeetingRange", () => {
  it("renders a Pacific range with a PT suffix", () => {
    // 18:00 UTC = 11:00 AM PDT; 19:30 UTC = 12:30 PM PDT.
    expect(formatMeetingRange("2026-08-02T18:00:00Z", "2026-08-02T19:30:00Z")).toBe(
      "Sun, Aug 2, 11:00 AM – 12:30 PM PT",
    );
  });

  it("omits the end time when there isn't one", () => {
    expect(formatMeetingRange("2026-08-02T18:00:00Z", null)).toBe("Sun, Aug 2, 11:00 AM PT");
  });
});

describe("formatMeetingDateTime", () => {
  it("formats a single instant in Pacific with PT", () => {
    expect(formatMeetingDateTime("2026-08-02T18:00:00Z")).toBe("Sun, Aug 2, 11:00 AM PT");
  });
});

describe("formatMeetingDateShort", () => {
  it("uses the Pacific date, not UTC, at the day boundary", () => {
    // 2026-08-03 05:00 UTC = 2026-08-02 22:00 PDT → the Pacific date is Aug 2.
    expect(formatMeetingDateShort("2026-08-03T05:00:00Z")).toBe("Aug 2");
  });
});
