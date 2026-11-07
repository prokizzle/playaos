import { describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));

import {
  type EventShiftCoverageRow,
  filterEventShiftCoverage,
  parseEventCoverageView,
  summarizeEventShiftCoverage,
  toEventShiftCoverageRow,
} from "./event-coverage";

const NOW = new Date("2036-08-25T19:00:00Z"); // 12:00 in Los Angeles
const TZ = "America/Los_Angeles";

function shift(overrides: Partial<Parameters<typeof toEventShiftCoverageRow>[0]> = {}) {
  return toEventShiftCoverageRow(
    {
      shiftId: "s",
      shiftTypeName: "Greeter",
      shiftDate: "2036-08-26",
      startTime: "09:00:00",
      endTime: "12:00:00",
      isPublished: true,
      maxSlots: 4,
      filledSeats: 1,
      waitlistedSignups: 0,
      ...overrides,
    },
    TZ,
    NOW,
  );
}

describe("toEventShiftCoverageRow", () => {
  it("marks a published, upcoming, limited shift with open seats as uncovered", () => {
    expect(shift()).toMatchObject({ openSeats: 3, started: false, uncovered: true });
  });

  it("never counts open seats on a shift with no limit", () => {
    expect(shift({ maxSlots: null })).toMatchObject({ openSeats: null, uncovered: false });
  });

  it("does not report an unpublished shift as uncovered", () => {
    expect(shift({ isPublished: false })).toMatchObject({ isPublished: false, uncovered: false });
    expect(shift({ isPublished: null }).isPublished).toBe(false);
  });

  it("does not report a started shift as uncovered, judged in the event timezone", () => {
    expect(shift({ shiftDate: "2036-08-25", startTime: "11:00:00" })).toMatchObject({
      started: true,
      uncovered: false,
    });
    expect(shift({ shiftDate: "2036-08-25", startTime: "13:00:00" })).toMatchObject({
      started: false,
      uncovered: true,
    });
  });

  it("clamps an overfilled shift to zero open seats", () => {
    expect(shift({ maxSlots: 2, filledSeats: 3 })).toMatchObject({ openSeats: 0, uncovered: false });
  });
});

describe("summarizeEventShiftCoverage", () => {
  const rows: EventShiftCoverageRow[] = [
    shift({ shiftId: "open", maxSlots: 4, filledSeats: 1 }),
    shift({ shiftId: "full", maxSlots: 2, filledSeats: 2 }),
    shift({ shiftId: "unlimited", maxSlots: null, filledSeats: 5 }),
    shift({ shiftId: "draft", isPublished: false, maxSlots: 3, filledSeats: 0 }),
    shift({ shiftId: "past", shiftDate: "2036-08-20", maxSlots: 3, filledSeats: 0, waitlistedSignups: 2 }),
  ];

  it("counts open seats only on uncovered shifts and unlimited shifts separately", () => {
    expect(summarizeEventShiftCoverage(rows)).toEqual({
      totalShifts: 5,
      publishedShifts: 4,
      unpublishedShifts: 1,
      unlimitedShifts: 1,
      startedShifts: 1,
      filledSeats: 8,
      waitlistedSignups: 2,
      uncoveredShifts: 1,
      openSeats: 3,
    });
  });

  it("reconciles each headline with its drilldown view", () => {
    const summary = summarizeEventShiftCoverage(rows);
    expect(filterEventShiftCoverage(rows, "uncovered").map((row) => row.shiftId)).toEqual(["open"]);
    expect(filterEventShiftCoverage(rows, "uncovered")).toHaveLength(summary.uncoveredShifts);
    expect(filterEventShiftCoverage(rows, "unpublished")).toHaveLength(summary.unpublishedShifts);
    expect(filterEventShiftCoverage(rows, "unlimited")).toHaveLength(summary.unlimitedShifts);
    expect(filterEventShiftCoverage(rows, "started")).toHaveLength(summary.startedShifts);
    expect(filterEventShiftCoverage(rows, "all")).toHaveLength(summary.totalShifts);
  });

  it("reports zeros for an event without shifts", () => {
    expect(summarizeEventShiftCoverage([])).toMatchObject({ totalShifts: 0, openSeats: 0, uncoveredShifts: 0 });
  });
});

describe("parseEventCoverageView", () => {
  it("accepts known views and falls back to all", () => {
    expect(parseEventCoverageView("uncovered")).toBe("uncovered");
    expect(parseEventCoverageView(["unpublished", "all"])).toBe("unpublished");
    expect(parseEventCoverageView("bogus")).toBe("all");
    expect(parseEventCoverageView(undefined)).toBe("all");
  });
});
