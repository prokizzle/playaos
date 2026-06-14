import { describe, expect, it } from "vitest";

import { buildSlotsForWindows, isSlotBlocked, selectActiveAvailabilityWindows } from "./slot-selectors";

describe("slot selectors", () => {
  it("filters windows to active interviewers", () => {
    expect(
      selectActiveAvailabilityWindows(
        [
          { interviewerId: "a", dayOfWeek: 6, startTime: "09:00", endTime: "10:00" },
          { interviewerId: "b", dayOfWeek: 6, startTime: "09:00", endTime: "10:00" },
        ],
        ["b"],
      ),
    ).toEqual([{ interviewerId: "b", dayOfWeek: 6, startTime: "09:00", endTime: "10:00" }]);
  });

  it("detects booking overlap with buffers", () => {
    expect(
      isSlotBlocked(1000, 2000, [{ startsAt: new Date(2500).toISOString(), endsAt: new Date(3000).toISOString() }], {
        bufferBeforeMinutes: 0,
        bufferAfterMinutes: 1,
      }),
    ).toBe(true);
  });

  it("builds available slots from matching day windows", () => {
    const slots = buildSlotsForWindows({
      now: new Date("2026-06-13T08:00:00.000Z"),
      windows: [{ interviewerId: "a", dayOfWeek: 6, startTime: "09:00", endTime: "10:00" }],
      bookings: [],
      params: {
        durationMinutes: 30,
        bufferBeforeMinutes: 0,
        bufferAfterMinutes: 0,
        minNoticeHours: 0,
        maxDaysAhead: 1,
      },
    });

    expect(slots).toHaveLength(2);
    expect(slots[0]?.startsAt).toBe("2026-06-13T09:00:00.000Z");
  });

  it("filters individual slots before minStart instead of dropping the whole day", () => {
    const slots = buildSlotsForWindows({
      now: new Date("2026-06-13T08:00:00.000Z"),
      windows: [{ interviewerId: "a", dayOfWeek: 6, startTime: "09:00", endTime: "11:00" }],
      bookings: [],
      params: {
        durationMinutes: 30,
        bufferBeforeMinutes: 0,
        bufferAfterMinutes: 0,
        minNoticeHours: 2, // 08:00 + 2h = 10:00 → exclude 09:00, 09:30; include 10:00, 10:30
        maxDaysAhead: 1,
      },
    });

    expect(slots.map((s) => s.startsAt)).toEqual(["2026-06-13T10:00:00.000Z", "2026-06-13T10:30:00.000Z"]);
  });

  it("excludes future-day slots that fall within the notice window", () => {
    const slots = buildSlotsForWindows({
      now: new Date("2026-06-13T22:00:00.000Z"),
      windows: [{ interviewerId: "a", dayOfWeek: 0, startTime: "01:00", endTime: "03:00" }],
      bookings: [],
      params: {
        durationMinutes: 60,
        bufferBeforeMinutes: 0,
        bufferAfterMinutes: 0,
        minNoticeHours: 5, // 22:00 + 5h = 03:00 next day → exclude 01:00, 02:00
        maxDaysAhead: 2,
      },
    });

    expect(slots).toHaveLength(0);
  });
});
