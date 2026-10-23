import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AvailabilityOverride, AvailabilityPattern, BookingConfig, TimeSlot } from "./slots";
import { formatSlotsForTimezone, generateSlots, selectInterviewer } from "./slots";

const BASE_CONFIG: BookingConfig = {
  duration_minutes: 45,
  buffer_before_minutes: 0,
  buffer_after_minutes: 0,
  min_notice_hours: 0,
  max_days_ahead: 1,
};

// Fix "now" to a known Monday 2026-03-02 at 08:00 UTC
// Monday = day 1 in date-fns (0=Sunday)
const FIXED_NOW = new Date("2026-03-02T08:00:00Z");

describe("generateSlots", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns empty array when interviewer has no patterns", () => {
    const slots = generateSlots("iv-1", [], [], [], [], BASE_CONFIG, "America/Los_Angeles");
    expect(slots).toHaveLength(0);
  });

  it("returns slots for a matching day-of-week pattern", () => {
    // day_of_week=1 (Monday) with availability 09:00-10:30 Pacific (UTC-8 in March)
    const patterns: AvailabilityPattern[] = [
      { day_of_week: 1, start_time: "09:00:00", end_time: "10:30:00", timezone: "America/Los_Angeles" },
    ];

    const slots = generateSlots("iv-1", patterns, [], [], [], BASE_CONFIG, "America/Los_Angeles");

    // 09:00-10:30 Pacific → 17:00-18:30 UTC (90 min range with 45-min slots @ 30-min increments)
    // First slot: 17:00-17:45, Second: 17:30-18:15 (fits since 17:30 + 45 = 18:15 ≤ 18:30)
    // Third would be 18:00-18:45 which is > 18:30, so only 2 slots
    expect(slots.length).toBeGreaterThanOrEqual(1);
    expect(slots.every((s) => s.interviewerId === "iv-1")).toBe(true);
    expect(slots.every((s) => s.end.getTime() - s.start.getTime() === 45 * 60 * 1000)).toBe(true);
  });

  it("excludes slots that conflict with busy times", () => {
    const patterns: AvailabilityPattern[] = [
      { day_of_week: 1, start_time: "09:00:00", end_time: "12:00:00", timezone: "America/Los_Angeles" },
    ];

    // Block out 09:00-12:00 Pacific (17:00-20:00 UTC) entirely
    const busySlots = [{ start: new Date("2026-03-02T17:00:00Z"), end: new Date("2026-03-02T20:00:00Z") }];

    const slots = generateSlots("iv-1", patterns, [], busySlots, [], BASE_CONFIG, "America/Los_Angeles");
    expect(slots).toHaveLength(0);
  });

  it("excludes slots when blocked by override", () => {
    const patterns: AvailabilityPattern[] = [
      { day_of_week: 1, start_time: "09:00:00", end_time: "12:00:00", timezone: "America/Los_Angeles" },
    ];

    const overrides: AvailabilityOverride[] = [
      { override_date: "2026-03-02", override_type: "block", start_time: null, end_time: null },
    ];

    const slots = generateSlots("iv-1", patterns, overrides, [], [], BASE_CONFIG, "America/Los_Angeles");
    expect(slots).toHaveLength(0);
  });

  it("uses available override instead of patterns", () => {
    // Normally no availability on Monday (no patterns for day 1)
    const patterns: AvailabilityPattern[] = [
      { day_of_week: 0, start_time: "09:00:00", end_time: "10:30:00", timezone: "America/Los_Angeles" }, // Sunday
    ];

    // Override: available on 2026-03-02 (Monday) from 14:00-15:30 Pacific
    const overrides: AvailabilityOverride[] = [
      {
        override_date: "2026-03-02",
        override_type: "available",
        start_time: "14:00:00",
        end_time: "15:30:00",
      },
    ];

    const slots = generateSlots("iv-1", patterns, overrides, [], [], BASE_CONFIG, "America/Los_Angeles");
    // Should get slots from the override, not from patterns
    expect(slots.length).toBeGreaterThanOrEqual(1);
  });

  it("excludes existing bookings via buffer conversion", () => {
    const patterns: AvailabilityPattern[] = [
      { day_of_week: 1, start_time: "09:00:00", end_time: "10:30:00", timezone: "America/Los_Angeles" },
    ];

    // Existing booking covering the entire window
    const existingBookings = [{ starts_at: "2026-03-02T17:00:00Z", ends_at: "2026-03-02T18:30:00Z" }];

    const slots = generateSlots("iv-1", patterns, [], [], existingBookings, BASE_CONFIG, "America/Los_Angeles");
    expect(slots).toHaveLength(0);
  });

  it("respects min_notice_hours", () => {
    // Set min notice to 24 hours - today's slots should all be excluded
    const config = { ...BASE_CONFIG, min_notice_hours: 24 };
    const patterns: AvailabilityPattern[] = [
      { day_of_week: 1, start_time: "09:00:00", end_time: "10:30:00", timezone: "America/Los_Angeles" },
    ];

    const slots = generateSlots("iv-1", patterns, [], [], [], config, "America/Los_Angeles");
    // All slots on 2026-03-02 are within 24 hours of "now" (08:00 UTC)
    expect(slots).toHaveLength(0);
  });
});

describe("formatSlotsForTimezone", () => {
  it("returns empty array for empty input", () => {
    expect(formatSlotsForTimezone([], "America/Los_Angeles")).toHaveLength(0);
  });

  it("formats slots with ISO start/end and localized strings", () => {
    const slots: TimeSlot[] = [
      {
        start: new Date("2026-03-02T17:00:00Z"),
        end: new Date("2026-03-02T17:45:00Z"),
        interviewerId: "iv-1",
      },
    ];

    const formatted = formatSlotsForTimezone(slots, "America/Los_Angeles");
    expect(formatted).toHaveLength(1);
    expect(formatted[0].start).toBe("2026-03-02T17:00:00.000Z");
    expect(formatted[0].end).toBe("2026-03-02T17:45:00.000Z");
    expect(formatted[0].interviewerId).toBe("iv-1");
    // Local time in PST (UTC-8) = 09:00 and 09:45
    expect(formatted[0].startLocal).toBe("2026-03-02T09:00:00");
    expect(formatted[0].endLocal).toBe("2026-03-02T09:45:00");
  });
});

describe("selectInterviewer", () => {
  it("returns null when slots is empty", () => {
    const result = selectInterviewer([], [{ interviewer_id: "iv-1", pending_interviews: 0, last_assigned_at: null }]);
    expect(result).toBeNull();
  });

  it("returns null when no workloads match available interviewers", () => {
    const slots: TimeSlot[] = [{ start: new Date(), end: new Date(), interviewerId: "iv-1" }];
    const result = selectInterviewer(slots, [
      { interviewer_id: "iv-2", pending_interviews: 0, last_assigned_at: null },
    ]);
    expect(result).toBeNull();
  });

  it("prefers interviewer with fewer pending interviews", () => {
    const slots: TimeSlot[] = [
      { start: new Date(), end: new Date(), interviewerId: "iv-1" },
      { start: new Date(), end: new Date(), interviewerId: "iv-2" },
    ];
    const workloads = [
      { interviewer_id: "iv-1", pending_interviews: 5, last_assigned_at: null },
      { interviewer_id: "iv-2", pending_interviews: 1, last_assigned_at: null },
    ];
    expect(selectInterviewer(slots, workloads)).toBe("iv-2");
  });

  it("prefers interviewer with null last_assigned_at (never assigned) on tie", () => {
    const slots: TimeSlot[] = [
      { start: new Date(), end: new Date(), interviewerId: "iv-1" },
      { start: new Date(), end: new Date(), interviewerId: "iv-2" },
    ];
    const workloads = [
      { interviewer_id: "iv-1", pending_interviews: 2, last_assigned_at: "2026-03-01T00:00:00Z" },
      { interviewer_id: "iv-2", pending_interviews: 2, last_assigned_at: null },
    ];
    expect(selectInterviewer(slots, workloads)).toBe("iv-2");
  });

  it("prefers interviewer assigned longest ago on equal count", () => {
    const slots: TimeSlot[] = [
      { start: new Date(), end: new Date(), interviewerId: "iv-1" },
      { start: new Date(), end: new Date(), interviewerId: "iv-2" },
    ];
    const workloads = [
      { interviewer_id: "iv-1", pending_interviews: 2, last_assigned_at: "2026-02-01T00:00:00Z" },
      { interviewer_id: "iv-2", pending_interviews: 2, last_assigned_at: "2026-03-01T00:00:00Z" },
    ];
    // iv-1 was assigned longer ago → preferred
    expect(selectInterviewer(slots, workloads)).toBe("iv-1");
  });

  it("returns the only available interviewer", () => {
    const slots: TimeSlot[] = [{ start: new Date(), end: new Date(), interviewerId: "iv-1" }];
    const workloads = [{ interviewer_id: "iv-1", pending_interviews: 3, last_assigned_at: null }];
    expect(selectInterviewer(slots, workloads)).toBe("iv-1");
  });

  it("returns 0 comparison (stable order) when both have null last_assigned_at and equal pending", () => {
    const slots: TimeSlot[] = [
      { start: new Date(), end: new Date(), interviewerId: "iv-1" },
      { start: new Date(), end: new Date(), interviewerId: "iv-2" },
    ];
    const workloads = [
      { interviewer_id: "iv-1", pending_interviews: 2, last_assigned_at: null },
      { interviewer_id: "iv-2", pending_interviews: 2, last_assigned_at: null },
    ];
    // Both equal → comparator returns 0 (line 236) → stable: iv-1 stays first
    const result = selectInterviewer(slots, workloads);
    expect(result).toBe("iv-1");
  });

  it("covers both null-before-dated and dated-before-null comparator orderings with 3 interviewers", () => {
    // 3 interviewers with equal pending forces the sort to call comparator in multiple directions,
    // ensuring both the '!aDate && bDate → -1' (line 234) and 'aDate && !bDate → 1' (line 235) branches run.
    const slots: TimeSlot[] = [
      { start: new Date(), end: new Date(), interviewerId: "iv-1" },
      { start: new Date(), end: new Date(), interviewerId: "iv-2" },
      { start: new Date(), end: new Date(), interviewerId: "iv-3" },
    ];
    const workloads = [
      { interviewer_id: "iv-1", pending_interviews: 2, last_assigned_at: "2026-03-01T00:00:00Z" },
      { interviewer_id: "iv-2", pending_interviews: 2, last_assigned_at: null },
      { interviewer_id: "iv-3", pending_interviews: 2, last_assigned_at: "2026-01-01T00:00:00Z" },
    ];
    // iv-2 (never assigned) wins; among dated ones iv-3 was earlier
    const result = selectInterviewer(slots, workloads);
    expect(result).toBe("iv-2");
  });
});
