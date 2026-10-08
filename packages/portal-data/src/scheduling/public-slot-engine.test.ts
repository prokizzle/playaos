import { afterEach, expect, it, vi } from "vitest";

import { generateSlots } from "./public-slot-engine";

afterEach(() => vi.useRealTimers());
it("uses the interviewer's timezone across DST and excludes calendar conflicts", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-03-12T00:00:00Z"));
  const slots = generateSlots(
    "interviewer",
    [{ day_of_week: 0, start_time: "09:00:00", end_time: "10:00:00", timezone: "America/Los_Angeles" }],
    [],
    [{ start: new Date("2027-03-14T16:00:00Z"), end: new Date("2027-03-14T16:30:00Z") }],
    [],
    { duration_minutes: 30, buffer_before_minutes: 0, buffer_after_minutes: 0, min_notice_hours: 0, max_days_ahead: 3 },
    "UTC",
  );
  expect(slots.map((slot) => slot.start.toISOString())).toEqual(["2027-03-14T16:30:00.000Z"]);
});
