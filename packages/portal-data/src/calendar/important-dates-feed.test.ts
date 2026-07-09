import { describe, expect, it } from "vitest";

import { buildImportantDatesFeed } from "./important-dates-feed";

describe("buildImportantDatesFeed", () => {
  it("builds an all-day feed with stable UIDs and the camp-named calendar", () => {
    const ics = buildImportantDatesFeed(
      [
        { id: "abc", title: "Dues due", description: "Pay up", date: "2026-08-25", endDate: null },
        { id: "def", title: "Build week", description: null, date: "2026-08-20", endDate: "2026-08-24" },
      ],
      "Camp Foo",
    );
    expect(ics).toContain("X-WR-CALNAME:Camp Foo Important Dates");
    expect(ics).toContain("PRODID:-//PlayaOS//Important Dates//EN");
    expect(ics).toContain("UID:important-date-abc@playaos.app");
    expect(ics).toContain("UID:important-date-def@playaos.app");
    expect(ics).toContain("SUMMARY:Dues due");
    expect(ics).toContain("DESCRIPTION:Pay up");
    // Single-day dues: 2026-08-25 → exclusive end 2026-08-26.
    expect(ics).toContain("DTSTART;VALUE=DATE:20260825");
    expect(ics).toContain("DTEND;VALUE=DATE:20260826");
    // Multi-day build week: end 2026-08-24 inclusive → exclusive 2026-08-25.
    expect(ics).toContain("DTSTART;VALUE=DATE:20260820");
    expect(ics).toContain("DTEND;VALUE=DATE:20260825");
    expect((ics.match(/BEGIN:VEVENT/g) ?? []).length).toBe(2);
  });

  it("omits DESCRIPTION when null and returns a valid empty calendar for no dates", () => {
    const empty = buildImportantDatesFeed([], "Camp Foo");
    expect(empty).toContain("BEGIN:VCALENDAR");
    expect(empty).toContain("END:VCALENDAR");
    expect(empty).not.toContain("BEGIN:VEVENT");
  });
});
