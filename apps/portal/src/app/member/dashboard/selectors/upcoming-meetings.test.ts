import { describe, expect, it } from "vitest";

import { aggregateUpcomingMeetings, type MeetingRow } from "./upcoming-meetings";

const now = new Date("2026-06-01T12:00:00Z");

function row(id: string, startsAt: string | null, overrides: Partial<MeetingRow> = {}): MeetingRow {
  return {
    id,
    title: `Meeting ${id}`,
    isMandatory: false,
    targetGroup: "all_members",
    startsAt,
    ...overrides,
  };
}

describe("aggregateUpcomingMeetings", () => {
  it("returns empty when no rows", () => {
    expect(aggregateUpcomingMeetings({ rows: [], rsvpedMeetingIds: new Set(), isAdmin: false, now })).toEqual([]);
  });

  it("collapses multiple date options into one meeting record", () => {
    const rows = [row("a", "2026-06-10T18:00:00Z"), row("a", "2026-06-11T18:00:00Z")];
    const result = aggregateUpcomingMeetings({ rows, rsvpedMeetingIds: new Set(), isAdmin: false, now });
    expect(result).toHaveLength(1);
    expect(result[0].earliest_date).toBe("2026-06-10T18:00:00Z");
  });

  it("filters out meetings whose date options are all in the past", () => {
    const rows = [row("past", "2026-05-01T00:00:00Z"), row("future", "2026-07-01T00:00:00Z")];
    const result = aggregateUpcomingMeetings({ rows, rsvpedMeetingIds: new Set(), isAdmin: false, now });
    expect(result.map((m) => m.id)).toEqual(["future"]);
  });

  it("hides admin-only meetings from non-admins", () => {
    const rows = [
      row("public", "2026-07-01T00:00:00Z"),
      row("admin-only", "2026-07-01T00:00:00Z", { targetGroup: "admins" }),
    ];
    const memberView = aggregateUpcomingMeetings({ rows, rsvpedMeetingIds: new Set(), isAdmin: false, now });
    const adminView = aggregateUpcomingMeetings({ rows, rsvpedMeetingIds: new Set(), isAdmin: true, now });
    expect(memberView.map((m) => m.id)).toEqual(["public"]);
    expect(adminView.map((m) => m.id).sort()).toEqual(["admin-only", "public"]);
  });

  it("marks has_rsvped based on the set", () => {
    const rows = [row("a", "2026-07-01T00:00:00Z"), row("b", "2026-07-01T00:00:00Z")];
    const result = aggregateUpcomingMeetings({
      rows,
      rsvpedMeetingIds: new Set(["b"]),
      isAdmin: false,
      now,
    });
    expect(result.find((m) => m.id === "a")?.has_rsvped).toBe(false);
    expect(result.find((m) => m.id === "b")?.has_rsvped).toBe(true);
  });

  it("respects the limit", () => {
    const rows = Array.from({ length: 6 }, (_, i) => row(`m${i}`, `2026-07-0${i + 1}T00:00:00Z`));
    const result = aggregateUpcomingMeetings({ rows, rsvpedMeetingIds: new Set(), isAdmin: false, now, limit: 2 });
    expect(result).toHaveLength(2);
  });

  it("sorts by earliest upcoming date before slicing", () => {
    // Insertion order is reversed vs. chronological. With sort-before-slice
    // the result must still be the soonest two, not the first two inserted.
    const rows = [
      row("late", "2026-09-15T00:00:00Z"),
      row("soonest", "2026-06-15T00:00:00Z"),
      row("mid", "2026-07-15T00:00:00Z"),
    ];
    const result = aggregateUpcomingMeetings({ rows, rsvpedMeetingIds: new Set(), isAdmin: false, now, limit: 2 });
    expect(result.map((m) => m.id)).toEqual(["soonest", "mid"]);
  });

  it("uses the earliest UPCOMING option (skips past options on a multi-option meeting)", () => {
    const rows = [row("a", "2026-05-01T00:00:00Z"), row("a", "2026-07-01T00:00:00Z"), row("a", "2026-08-01T00:00:00Z")];
    const result = aggregateUpcomingMeetings({ rows, rsvpedMeetingIds: new Set(), isAdmin: false, now });
    expect(result).toHaveLength(1);
    expect(result[0].earliest_date).toBe("2026-07-01T00:00:00Z");
  });
});
