import { describe, expect, it } from "vitest";

import { getEventDateBounds } from "./utils";

describe("getEventDateBounds", () => {
  it("uses end_date for the end bound of a multi-day event (the shift-cap bug)", () => {
    // A single "Gate Opens" row spanning the whole burn: date is the first day, end_date the last.
    expect(getEventDateBounds([{ date: "2026-08-30", endDate: "2026-09-07", category: "event" }])).toEqual({
      start: "2026-08-30",
      end: "2026-09-07",
    });
  });

  it("falls back to date when end_date is null (single-day event)", () => {
    expect(getEventDateBounds([{ date: "2026-08-30", endDate: null, category: "event" }])).toEqual({
      start: "2026-08-30",
      end: "2026-08-30",
    });
  });

  it("spans the earliest start and latest end across multiple event rows", () => {
    expect(
      getEventDateBounds([
        { date: "2026-09-01", endDate: null, category: "event" },
        { date: "2026-08-28", endDate: "2026-08-29", category: "event" },
        { date: "2026-08-30", endDate: "2026-09-07", category: "event" },
      ]),
    ).toEqual({ start: "2026-08-28", end: "2026-09-07" });
  });

  it("ignores non-event categories when computing bounds", () => {
    expect(
      getEventDateBounds([
        { date: "2026-08-15", endDate: "2026-08-29", category: "build" },
        { date: "2026-08-30", endDate: "2026-09-07", category: "event" },
        { date: "2026-09-08", endDate: "2026-09-12", category: "strike" },
      ]),
    ).toEqual({ start: "2026-08-30", end: "2026-09-07" });
  });

  it("returns null bounds when there are no event rows", () => {
    expect(getEventDateBounds([{ date: "2026-08-15", endDate: null, category: "build" }])).toEqual({
      start: null,
      end: null,
    });
    expect(getEventDateBounds([])).toEqual({ start: null, end: null });
  });
});
