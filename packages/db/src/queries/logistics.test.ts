import { describe, expect, it } from "vitest";

import { assembleLogisticsSummary } from "./logistics";

describe("assembleLogisticsSummary", () => {
  it("prefers per-day SAP slots when day allocations exist", () => {
    const summary = assembleLogisticsSummary({
      year: 2026,
      buildWeek: null,
      strikeCrew: null,
      sapDay: { dayCount: 3, totalSlots: 45 },
      sapAlloc: { totalAllocated: 100 },
      sapAssigned: 12,
      dailyPresent: [10, 25, 18],
      unsureDate: 2,
      ticketGap: 1,
      vehiclePassGap: 4,
    });

    expect(summary.sapAllocated).toBe(45);
    expect(summary.sapRemaining).toBe(33);
    expect(summary.peakAttendance).toBe(25);
  });

  it("falls back to total SAP allocation when no day rows exist", () => {
    const summary = assembleLogisticsSummary({
      year: 2026,
      buildWeek: { sapCount: 5, confirmedBuildWeek: 3 },
      strikeCrew: { strikeCrewCount: 2 },
      sapDay: { dayCount: 0, totalSlots: 99 },
      sapAlloc: { totalAllocated: 20 },
      sapAssigned: 25,
      dailyPresent: [],
      unsureDate: 0,
      ticketGap: 0,
      vehiclePassGap: 0,
    });

    expect(summary).toEqual({
      year: 2026,
      buildWeekCount: 5,
      confirmedBuildWeek: 3,
      strikeCrewCount: 2,
      sapAllocated: 20,
      sapAssigned: 25,
      sapRemaining: 0,
      peakAttendance: 0,
      unsureDateCount: 0,
      ticketGapCount: 0,
      vehiclePassGapCount: 0,
    });
  });

  it("never returns negative sapRemaining when assigned exceeds allocated", () => {
    const summary = assembleLogisticsSummary({
      year: 2026,
      buildWeek: null,
      strikeCrew: null,
      sapDay: null,
      sapAlloc: { totalAllocated: 5 },
      sapAssigned: 8,
      dailyPresent: [3],
      unsureDate: 0,
      ticketGap: 0,
      vehiclePassGap: 0,
    });

    expect(summary.sapRemaining).toBe(0);
    expect(summary.peakAttendance).toBe(3);
  });
});
