import { describe, expect, it } from "vitest";

import {
  bucketDates,
  currentDateInTz,
  formatDateRange,
  type ImportantDate,
  resolveTimeZone,
  summarizeNotPastImportantDates,
} from "./important-dates-helpers";

function d(id: string, date: string, endDate: string | null = null): ImportantDate {
  return { id, title: id, description: null, date, endDate, category: null };
}

describe("bucketDates", () => {
  const today = "2026-08-25";

  it("buckets a single-day date by its position relative to today", () => {
    const { active, upcoming, past } = bucketDates(
      [d("a", "2026-08-25"), d("b", "2026-09-01"), d("c", "2026-08-01")],
      today,
    );
    expect(active.map((x) => x.id)).toEqual(["a"]);
    expect(upcoming.map((x) => x.id)).toEqual(["b"]);
    expect(past.map((x) => x.id)).toEqual(["c"]);
  });

  it("treats a range spanning today as active", () => {
    const { active, upcoming, past } = bucketDates([d("range", "2026-08-20", "2026-08-30")], today);
    expect(active.map((x) => x.id)).toEqual(["range"]);
    expect(upcoming).toHaveLength(0);
    expect(past).toHaveLength(0);
  });

  it("treats a range that has fully ended as past", () => {
    const { past } = bucketDates([d("range", "2026-08-01", "2026-08-10")], today);
    expect(past.map((x) => x.id)).toEqual(["range"]);
  });
});

describe("resolveTimeZone", () => {
  it("passes through a valid IANA zone", () => {
    expect(resolveTimeZone("America/New_York", "America/Los_Angeles")).toBe("America/New_York");
  });

  it("falls back when the candidate is missing or empty", () => {
    expect(resolveTimeZone(undefined, "America/Los_Angeles")).toBe("America/Los_Angeles");
    expect(resolveTimeZone("", "America/Los_Angeles")).toBe("America/Los_Angeles");
  });

  it("falls back when the candidate is an invalid zone instead of throwing", () => {
    expect(resolveTimeZone("Not/AZone", "America/Los_Angeles")).toBe("America/Los_Angeles");
  });
});

describe("currentDateInTz", () => {
  it("returns the calendar date in the camp timezone, not UTC", () => {
    // 05:00 UTC on Aug 25 is still Aug 24 (22:00) in Los Angeles.
    const at = new Date("2026-08-25T05:00:00Z");
    expect(currentDateInTz("America/Los_Angeles", at)).toBe("2026-08-24");
    expect(currentDateInTz("UTC", at)).toBe("2026-08-25");
  });
});

describe("summarizeNotPastImportantDates", () => {
  it("counts active and upcoming dates and picks the earliest not-past title", () => {
    const dates = [d("past", "2026-08-01"), d("active", "2026-08-20", "2026-08-30"), d("upcoming", "2026-09-01")];
    const result = summarizeNotPastImportantDates(dates, "2026-08-25");
    expect(result.count).toBe(2);
    expect(result.nextTitle).toBe("active");
  });

  it("returns zero when every date has ended", () => {
    const result = summarizeNotPastImportantDates([d("old", "2026-07-01", "2026-07-10")], "2026-08-25");
    expect(result).toEqual({ count: 0, nextTitle: null });
  });
});

describe("formatDateRange", () => {
  it("renders the stored calendar day verbatim", () => {
    expect(formatDateRange("2026-08-25", null)).toContain("Aug 25");
  });

  it("renders a range with both endpoints", () => {
    const out = formatDateRange("2026-08-25", "2026-09-01");
    expect(out).toContain("Aug 25");
    expect(out).toContain("Sep 1");
    expect(out).toContain("–");
  });
});
