import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  assertNonOverlappingWindows,
  assertShiftCanPublish,
  assertValidDateCategory,
  assertValidDateDescription,
  assertValidDateRange,
  assertValidDateString,
  assertValidDateTitle,
  assertValidImportantDateData,
  assertValidMinMaxAmounts,
  assertValidNotifyDays,
  assertValidPricingAmount,
  assertValidPricingWindowData,
  assertValidShiftData,
  assertValidShiftDuration,
  assertValidShiftSignupStatus,
  assertValidShiftSignupTransition,
  assertValidShiftSlots,
  assertValidTimeString,
  assertValidTimestamp,
  assertValidTimestampRange,
  assertValidYear,
  buildTimeline,
  CATEGORY_COLORS,
  CATEGORY_PRIORITY,
  calculateShiftDuration,
  DATE_CATEGORIES,
  daysUntil,
  formatDaysUntil,
  getCurrentPricingWindow,
  getDateUrgency,
  getNextPricingWindow,
  getPastDates,
  getUpcomingDates,
  getUpcomingReminders,
  getYearFromDate,
  groupTimelineByCategory,
  IMPORTANT_DATE_CONSTRAINTS,
  isDateFuture,
  isDateInRange,
  isDatePast,
  isDateToday,
  isShiftDraft,
  isShiftPublished,
  isTimestampInRange,
  isValidShiftSignupTransition,
  PRICING_CONSTRAINTS,
  PRICING_WINDOW_NAMES,
  parseDate,
  parseNotifyDays,
  REMINDER_CONSTRAINTS,
  SHIFT_SIGNUP_STATUSES,
  SHIFT_SIGNUP_TRANSITIONS,
  SHIFT_SLOT_CONSTRAINTS,
  shouldSendReminderToday,
} from "./important-dates";
import { ContractError } from "./index";

describe("Date Categories", () => {
  describe("assertValidDateCategory", () => {
    it("accepts valid categories", () => {
      for (const category of DATE_CATEGORIES) {
        expect(() => assertValidDateCategory(category)).not.toThrow();
      }
    });

    it("rejects invalid category", () => {
      expect(() => assertValidDateCategory("invalid")).toThrow(ContractError);
      expect(() => assertValidDateCategory("")).toThrow(ContractError);
    });
  });

  it("CATEGORY_COLORS has all categories", () => {
    for (const category of DATE_CATEGORIES) {
      expect(CATEGORY_COLORS[category]).toBeDefined();
    }
  });

  it("CATEGORY_PRIORITY has all categories", () => {
    for (const category of DATE_CATEGORIES) {
      expect(CATEGORY_PRIORITY[category]).toBeDefined();
    }
  });
});

describe("Important Date Validation", () => {
  describe("assertValidDateTitle", () => {
    it("accepts valid titles", () => {
      expect(() => assertValidDateTitle("Dues Deadline")).not.toThrow();
      expect(() => assertValidDateTitle("A")).not.toThrow();
    });

    it("rejects empty titles", () => {
      expect(() => assertValidDateTitle("")).toThrow(ContractError);
      expect(() => assertValidDateTitle("   ")).toThrow(ContractError);
    });

    it("rejects titles exceeding max length", () => {
      expect(() => assertValidDateTitle("x".repeat(IMPORTANT_DATE_CONSTRAINTS.titleMaxLength + 1))).toThrow(
        ContractError,
      );
    });
  });

  describe("assertValidDateDescription", () => {
    it("accepts valid descriptions", () => {
      expect(() => assertValidDateDescription("A description")).not.toThrow();
      expect(() => assertValidDateDescription(null)).not.toThrow();
      expect(() => assertValidDateDescription("")).not.toThrow();
    });

    it("rejects descriptions exceeding max length", () => {
      expect(() => assertValidDateDescription("x".repeat(IMPORTANT_DATE_CONSTRAINTS.descriptionMaxLength + 1))).toThrow(
        ContractError,
      );
    });
  });

  describe("assertValidYear", () => {
    it("accepts valid years", () => {
      expect(() => assertValidYear(2025)).not.toThrow();
      expect(() => assertValidYear(IMPORTANT_DATE_CONSTRAINTS.minYear)).not.toThrow();
      expect(() => assertValidYear(IMPORTANT_DATE_CONSTRAINTS.maxYear)).not.toThrow();
    });

    it("rejects years outside range", () => {
      expect(() => assertValidYear(IMPORTANT_DATE_CONSTRAINTS.minYear - 1)).toThrow(ContractError);
      expect(() => assertValidYear(IMPORTANT_DATE_CONSTRAINTS.maxYear + 1)).toThrow(ContractError);
    });
  });

  describe("assertValidImportantDateData", () => {
    it("accepts valid data", () => {
      expect(() =>
        assertValidImportantDateData({
          title: "Dues Deadline",
          description: "Final deadline for dues",
          date: "2025-06-01",
          category: "dues",
          year: 2025,
          notify_days_before: [7, 3, 1],
        }),
      ).not.toThrow();
    });

    it("rejects invalid data", () => {
      expect(() =>
        assertValidImportantDateData({
          title: "",
          date: "2025-06-01",
          category: "dues",
          year: 2025,
        }),
      ).toThrow(ContractError);
    });
  });
});

describe("Date String Validation", () => {
  describe("assertValidDateString", () => {
    it("accepts valid date strings", () => {
      expect(() => assertValidDateString("2025-06-15")).not.toThrow();
      expect(() => assertValidDateString("2025-01-01")).not.toThrow();
      expect(() => assertValidDateString("2025-12-31")).not.toThrow();
    });

    it("rejects invalid formats", () => {
      expect(() => assertValidDateString("06/15/2025")).toThrow(ContractError);
      expect(() => assertValidDateString("2025/06/15")).toThrow(ContractError);
      expect(() => assertValidDateString("June 15, 2025")).toThrow(ContractError);
    });

    it("rejects invalid dates", () => {
      expect(() => assertValidDateString("2025-13-01")).toThrow(ContractError);
      expect(() => assertValidDateString("2025-00-01")).toThrow(ContractError);
    });
  });

  describe("assertValidTimestamp", () => {
    it("accepts valid timestamps", () => {
      expect(() => assertValidTimestamp("2025-06-15T10:00:00Z")).not.toThrow();
      expect(() => assertValidTimestamp("2025-06-15T10:00:00.000Z")).not.toThrow();
    });

    it("rejects invalid timestamps", () => {
      expect(() => assertValidTimestamp("not a timestamp")).toThrow(ContractError);
    });
  });

  describe("parseDate", () => {
    it("parses valid date strings", () => {
      const date = parseDate("2025-06-15");
      expect(date.getFullYear()).toBe(2025);
      expect(date.getMonth()).toBe(5); // 0-indexed
      expect(date.getDate()).toBe(15);
    });
  });

  describe("getYearFromDate", () => {
    it("extracts year correctly", () => {
      expect(getYearFromDate("2025-06-15")).toBe(2025);
      expect(getYearFromDate("2030-01-01")).toBe(2030);
    });
  });
});

describe("Reminder Rules", () => {
  // Use explicit local time to avoid timezone issues with vi.setSystemTime
  const JUNE_1_NOON = new Date(2025, 5, 1, 12, 0, 0); // June 1, 2025 at noon local time

  describe("assertValidNotifyDays", () => {
    it("accepts valid reminder arrays", () => {
      expect(() => assertValidNotifyDays([7, 3, 1])).not.toThrow();
      expect(() => assertValidNotifyDays([30])).not.toThrow();
      expect(() => assertValidNotifyDays([])).not.toThrow();
    });

    it("rejects non-integer days", () => {
      expect(() => assertValidNotifyDays([7.5])).toThrow(ContractError);
    });

    it("rejects negative days", () => {
      expect(() => assertValidNotifyDays([-1])).toThrow(ContractError);
    });

    it("rejects too many reminders", () => {
      const tooMany = Array.from({ length: REMINDER_CONSTRAINTS.maxReminders + 1 }, (_, i) => i);
      expect(() => assertValidNotifyDays(tooMany)).toThrow(ContractError);
    });
  });

  describe("parseNotifyDays", () => {
    it("parses comma-separated string", () => {
      expect(parseNotifyDays("7, 3, 1")).toEqual([7, 3, 1]);
    });

    it("handles empty input", () => {
      expect(parseNotifyDays("")).toEqual([]);
      expect(parseNotifyDays("   ")).toEqual([]);
    });

    it("filters invalid values", () => {
      expect(parseNotifyDays("7, abc, 3")).toEqual([7, 3]);
    });

    it("sorts descending", () => {
      expect(parseNotifyDays("1, 7, 3")).toEqual([7, 3, 1]);
    });
  });

  describe("getUpcomingReminders", () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(JUNE_1_NOON);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("returns reminders between now and event", () => {
      const reminders = getUpcomingReminders("2025-06-10", [14, 7, 3, 1]);
      // 14 days before is May 27 (past)
      // 7 days before is June 3 (future)
      // 3 days before is June 7 (future)
      // 1 day before is June 9 (future)
      expect(reminders.length).toBe(3);
    });

    it("returns empty for past dates", () => {
      const reminders = getUpcomingReminders("2025-05-01", [7, 3, 1]);
      expect(reminders).toEqual([]);
    });
  });

  describe("shouldSendReminderToday", () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(JUNE_1_NOON);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("returns true when reminder matches", () => {
      // Event on June 8, 7 days from June 1
      expect(shouldSendReminderToday("2025-06-08", [7, 3, 1])).toBe(true);
    });

    it("returns false when no reminder matches", () => {
      // Event on June 10, 9 days from June 1
      expect(shouldSendReminderToday("2025-06-10", [7, 3, 1])).toBe(false);
    });
  });
});

describe("Date Timeline Rules", () => {
  // Use explicit local time to avoid timezone issues with vi.setSystemTime
  const JUNE_15_NOON = new Date(2025, 5, 15, 12, 0, 0); // June 15, 2025 at noon local time

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(JUNE_15_NOON);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("daysUntil", () => {
    it("calculates positive days correctly", () => {
      expect(daysUntil("2025-06-20")).toBe(5);
    });

    it("calculates negative days correctly", () => {
      expect(daysUntil("2025-06-10")).toBe(-5);
    });

    it("returns 0 for today", () => {
      expect(daysUntil("2025-06-15")).toBe(0);
    });
  });

  describe("isDatePast/Today/Future", () => {
    it("identifies past dates", () => {
      expect(isDatePast("2025-06-10")).toBe(true);
      expect(isDatePast("2025-06-15")).toBe(false);
    });

    it("identifies today", () => {
      expect(isDateToday("2025-06-15")).toBe(true);
      expect(isDateToday("2025-06-16")).toBe(false);
    });

    it("identifies future dates", () => {
      expect(isDateFuture("2025-06-20")).toBe(true);
      expect(isDateFuture("2025-06-15")).toBe(false);
    });
  });

  describe("getDateUrgency", () => {
    it("returns correct urgency levels", () => {
      expect(getDateUrgency("2025-06-10")).toBe("past");
      expect(getDateUrgency("2025-06-15")).toBe("today");
      expect(getDateUrgency("2025-06-17")).toBe("imminent"); // 2 days
      expect(getDateUrgency("2025-06-20")).toBe("soon"); // 5 days
      expect(getDateUrgency("2025-06-30")).toBe("upcoming"); // 15 days
      expect(getDateUrgency("2025-08-15")).toBe("future"); // 61 days
    });
  });

  describe("formatDaysUntil", () => {
    it("formats correctly", () => {
      expect(formatDaysUntil("2025-06-10")).toBe("5 days ago");
      expect(formatDaysUntil("2025-06-14")).toBe("1 day ago");
      expect(formatDaysUntil("2025-06-15")).toBe("Today");
      expect(formatDaysUntil("2025-06-16")).toBe("Tomorrow");
      expect(formatDaysUntil("2025-06-20")).toBe("In 5 days");
    });
  });
});

describe("Date Range Validation", () => {
  describe("assertValidDateRange", () => {
    it("accepts valid ranges", () => {
      expect(() => assertValidDateRange("2025-06-01", "2025-06-15")).not.toThrow();
      expect(() => assertValidDateRange("2025-06-01", "2025-06-01")).not.toThrow(); // Same day
    });

    it("rejects invalid ranges", () => {
      expect(() => assertValidDateRange("2025-06-15", "2025-06-01")).toThrow(ContractError);
    });
  });

  describe("assertValidTimestampRange", () => {
    it("accepts valid ranges", () => {
      expect(() => assertValidTimestampRange("2025-06-01T10:00:00Z", "2025-06-01T12:00:00Z")).not.toThrow();
    });

    it("rejects invalid ranges", () => {
      expect(() => assertValidTimestampRange("2025-06-01T12:00:00Z", "2025-06-01T10:00:00Z")).toThrow(ContractError);
    });
  });

  describe("isDateInRange", () => {
    it("returns true for dates in range", () => {
      expect(isDateInRange("2025-06-10", "2025-06-01", "2025-06-15")).toBe(true);
      expect(isDateInRange("2025-06-01", "2025-06-01", "2025-06-15")).toBe(true); // Start
      expect(isDateInRange("2025-06-15", "2025-06-01", "2025-06-15")).toBe(true); // End
    });

    it("returns false for dates outside range", () => {
      expect(isDateInRange("2025-05-31", "2025-06-01", "2025-06-15")).toBe(false);
      expect(isDateInRange("2025-06-16", "2025-06-01", "2025-06-15")).toBe(false);
    });
  });

  describe("isTimestampInRange", () => {
    it("returns true for timestamps in range", () => {
      expect(isTimestampInRange("2025-06-01T11:00:00Z", "2025-06-01T10:00:00Z", "2025-06-01T12:00:00Z")).toBe(true);
    });

    it("returns false for timestamps outside range", () => {
      expect(isTimestampInRange("2025-06-01T09:00:00Z", "2025-06-01T10:00:00Z", "2025-06-01T12:00:00Z")).toBe(false);
    });
  });
});

describe("Pricing Window Rules", () => {
  describe("assertValidPricingAmount", () => {
    it("accepts valid amounts", () => {
      expect(() => assertValidPricingAmount(0)).not.toThrow();
      expect(() => assertValidPricingAmount(995)).not.toThrow();
      expect(() => assertValidPricingAmount(PRICING_CONSTRAINTS.maxAmount)).not.toThrow();
    });

    it("rejects amounts outside range", () => {
      expect(() => assertValidPricingAmount(-1)).toThrow(ContractError);
      expect(() => assertValidPricingAmount(PRICING_CONSTRAINTS.maxAmount + 1)).toThrow(ContractError);
    });
  });

  describe("assertValidMinMaxAmounts", () => {
    it("accepts valid combinations", () => {
      expect(() => assertValidMinMaxAmounts(100, 50, 150)).not.toThrow();
      expect(() => assertValidMinMaxAmounts(100, null, null)).not.toThrow();
      expect(() => assertValidMinMaxAmounts(100, 100, 100)).not.toThrow(); // All equal
    });

    it("rejects min > base", () => {
      expect(() => assertValidMinMaxAmounts(100, 150, 200)).toThrow(ContractError);
    });

    it("rejects max < base", () => {
      expect(() => assertValidMinMaxAmounts(100, 50, 75)).toThrow(ContractError);
    });

    it("rejects max < min", () => {
      expect(() => assertValidMinMaxAmounts(100, 80, 70)).toThrow(ContractError);
    });
  });

  describe("assertValidPricingWindowData", () => {
    it("accepts valid data", () => {
      expect(() =>
        assertValidPricingWindowData({
          name: "early_bird",
          fee_tier_id: "123",
          starts_at: "2025-01-01T00:00:00Z",
          ends_at: "2025-03-01T00:00:00Z",
          base_amount: 895,
          min_amount: 500,
          max_amount: 1000,
          year: 2025,
        }),
      ).not.toThrow();
    });

    it("rejects invalid time range", () => {
      expect(() =>
        assertValidPricingWindowData({
          name: "invalid",
          fee_tier_id: "123",
          starts_at: "2025-03-01T00:00:00Z",
          ends_at: "2025-01-01T00:00:00Z", // Before start
          base_amount: 895,
          year: 2025,
        }),
      ).toThrow(ContractError);
    });
  });

  describe("assertNonOverlappingWindows", () => {
    const existing = [
      { id: "1", starts_at: "2025-01-01T00:00:00Z", ends_at: "2025-03-01T00:00:00Z" },
      { id: "2", starts_at: "2025-03-01T00:00:00Z", ends_at: "2025-05-01T00:00:00Z" },
    ];

    it("accepts non-overlapping windows", () => {
      expect(() =>
        assertNonOverlappingWindows(existing, {
          starts_at: "2025-05-01T00:00:00Z",
          ends_at: "2025-07-01T00:00:00Z",
        }),
      ).not.toThrow();
    });

    it("rejects overlapping windows", () => {
      expect(() =>
        assertNonOverlappingWindows(existing, {
          starts_at: "2025-02-15T00:00:00Z",
          ends_at: "2025-04-01T00:00:00Z",
        }),
      ).toThrow(ContractError);
    });

    it("allows updating same window (by id)", () => {
      expect(() =>
        assertNonOverlappingWindows(existing, {
          id: "1",
          starts_at: "2025-01-15T00:00:00Z",
          ends_at: "2025-02-15T00:00:00Z",
        }),
      ).not.toThrow();
    });
  });

  describe("getCurrentPricingWindow", () => {
    // Use local time for consistency
    const FEB_15_NOON = new Date(2025, 1, 15, 12, 0, 0);

    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(FEB_15_NOON);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("returns current window", () => {
      const windows = [
        { name: "early", starts_at: "2025-01-01T00:00:00Z", ends_at: "2025-02-01T00:00:00Z" },
        { name: "regular", starts_at: "2025-02-01T00:00:00Z", ends_at: "2025-04-01T00:00:00Z" },
      ];
      expect(getCurrentPricingWindow(windows)?.name).toBe("regular");
    });

    it("returns null when no current window", () => {
      const windows = [{ name: "past", starts_at: "2024-01-01T00:00:00Z", ends_at: "2024-02-01T00:00:00Z" }];
      expect(getCurrentPricingWindow(windows)).toBeNull();
    });
  });

  describe("getNextPricingWindow", () => {
    const FEB_15_NOON = new Date(2025, 1, 15, 12, 0, 0);

    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(FEB_15_NOON);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("returns next window", () => {
      const windows = [
        { name: "regular", starts_at: "2025-02-01T00:00:00Z", ends_at: "2025-04-01T00:00:00Z" },
        { name: "late", starts_at: "2025-04-01T00:00:00Z", ends_at: "2025-06-01T00:00:00Z" },
      ];
      expect(getNextPricingWindow(windows)?.name).toBe("late");
    });

    it("returns null when no future windows", () => {
      const windows = [{ name: "past", starts_at: "2024-01-01T00:00:00Z", ends_at: "2024-02-01T00:00:00Z" }];
      expect(getNextPricingWindow(windows)).toBeNull();
    });
  });
});

describe("Shift Time Rules", () => {
  describe("assertValidTimeString", () => {
    it("accepts valid time strings", () => {
      expect(() => assertValidTimeString("10:00")).not.toThrow();
      expect(() => assertValidTimeString("10:00:00")).not.toThrow();
      expect(() => assertValidTimeString("23:59")).not.toThrow();
      expect(() => assertValidTimeString("00:00")).not.toThrow();
    });

    it("rejects invalid time strings", () => {
      expect(() => assertValidTimeString("25:00")).toThrow(ContractError);
      expect(() => assertValidTimeString("10:60")).toThrow(ContractError);
      expect(() => assertValidTimeString("10am")).toThrow(ContractError);
    });
  });

  describe("calculateShiftDuration", () => {
    it("calculates duration correctly", () => {
      expect(calculateShiftDuration("10:00", "13:00")).toBe(3);
      expect(calculateShiftDuration("10:30", "13:00")).toBe(2.5);
    });

    it("handles overnight shifts", () => {
      expect(calculateShiftDuration("22:00", "02:00")).toBe(4);
    });
  });

  describe("assertValidShiftDuration", () => {
    it("accepts valid durations", () => {
      expect(() => assertValidShiftDuration("10:00", "13:00")).not.toThrow(); // 3 hours
    });

    it("rejects too short shifts", () => {
      expect(() => assertValidShiftDuration("10:00", "10:30")).toThrow(ContractError);
    });

    it("rejects too long shifts", () => {
      expect(() => assertValidShiftDuration("10:00", "23:00")).toThrow(ContractError); // 13 hours
    });
  });
});

describe("Shift Slot Rules", () => {
  describe("assertValidShiftSlots", () => {
    it("accepts valid slot counts", () => {
      expect(() => assertValidShiftSlots(1)).not.toThrow();
      expect(() => assertValidShiftSlots(6)).not.toThrow();
      expect(() => assertValidShiftSlots(SHIFT_SLOT_CONSTRAINTS.maxSlots)).not.toThrow();
    });

    it("rejects zero slots", () => {
      expect(() => assertValidShiftSlots(0)).toThrow(ContractError);
    });

    it("rejects exceeding max", () => {
      expect(() => assertValidShiftSlots(SHIFT_SLOT_CONSTRAINTS.maxSlots + 1)).toThrow(ContractError);
    });
  });

  describe("assertValidShiftData", () => {
    it("accepts valid shift data", () => {
      expect(() =>
        assertValidShiftData({
          shift_date: "2025-08-25",
          start_time: "10:00",
          end_time: "13:00",
          max_slots: 6,
          year: 2025,
        }),
      ).not.toThrow();
    });

    it("accepts shifts without times", () => {
      expect(() =>
        assertValidShiftData({
          shift_date: "2025-08-25",
          max_slots: 6,
          year: 2025,
        }),
      ).not.toThrow();
    });
  });
});

describe("Shift Signup Status State Machine", () => {
  describe("assertValidShiftSignupStatus", () => {
    it("accepts valid statuses", () => {
      for (const status of SHIFT_SIGNUP_STATUSES) {
        expect(() => assertValidShiftSignupStatus(status)).not.toThrow();
      }
    });

    it("rejects invalid status", () => {
      expect(() => assertValidShiftSignupStatus("invalid")).toThrow(ContractError);
    });
  });

  describe("isValidShiftSignupTransition", () => {
    it("allows signed_up to confirmed", () => {
      expect(isValidShiftSignupTransition("signed_up", "confirmed")).toBe(true);
    });

    it("allows signed_up to completed", () => {
      expect(isValidShiftSignupTransition("signed_up", "completed")).toBe(true);
    });

    it("allows signed_up to no_show", () => {
      expect(isValidShiftSignupTransition("signed_up", "no_show")).toBe(true);
    });

    it("allows confirmed to completed", () => {
      expect(isValidShiftSignupTransition("confirmed", "completed")).toBe(true);
    });

    it("allows no_show to signed_up (correction)", () => {
      expect(isValidShiftSignupTransition("no_show", "signed_up")).toBe(true);
    });

    it("disallows completed to anything", () => {
      expect(isValidShiftSignupTransition("completed", "signed_up")).toBe(false);
      expect(isValidShiftSignupTransition("completed", "no_show")).toBe(false);
    });
  });

  describe("assertValidShiftSignupTransition", () => {
    it("allows valid transitions", () => {
      expect(() => assertValidShiftSignupTransition("signed_up", "confirmed")).not.toThrow();
    });

    it("allows creation in any status", () => {
      expect(() => assertValidShiftSignupTransition(null, "signed_up")).not.toThrow();
      expect(() => assertValidShiftSignupTransition(null, "confirmed")).not.toThrow();
    });

    it("rejects invalid transitions", () => {
      expect(() => assertValidShiftSignupTransition("completed", "signed_up")).toThrow(ContractError);
    });
  });
});

describe("Timeline Summary", () => {
  // Use explicit local time to avoid timezone issues
  const JUNE_15_NOON = new Date(2025, 5, 15, 12, 0, 0);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(JUNE_15_NOON);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const testDates = [
    { id: "1", title: "Past Event", date: "2025-06-10", category: "event", is_visible: true },
    { id: "2", title: "Dues Deadline", date: "2025-06-20", category: "dues", is_visible: true },
    { id: "3", title: "Hidden", date: "2025-06-25", category: "other", is_visible: false },
    { id: "4", title: "Document Due", date: "2025-06-20", category: "documents", is_visible: true },
  ];

  describe("buildTimeline", () => {
    it("filters hidden dates", () => {
      const timeline = buildTimeline(testDates);
      expect(timeline.find((d) => d.title === "Hidden")).toBeUndefined();
    });

    it("sorts by date then priority", () => {
      const timeline = buildTimeline(testDates);
      expect(timeline[0].title).toBe("Past Event"); // June 10
      // June 20: dues (priority 1) before documents (priority 3)
      expect(timeline[1].title).toBe("Dues Deadline");
      expect(timeline[2].title).toBe("Document Due");
    });

    it("calculates days_until and urgency", () => {
      const timeline = buildTimeline(testDates);
      const duesDate = timeline.find((d) => d.title === "Dues Deadline");
      expect(duesDate?.days_until).toBe(5);
      expect(duesDate?.urgency).toBe("soon");
    });
  });

  describe("getUpcomingDates", () => {
    it("returns only future dates", () => {
      const timeline = buildTimeline(testDates);
      const upcoming = getUpcomingDates(timeline);
      expect(upcoming.every((d) => d.days_until >= 0)).toBe(true);
    });

    it("respects limit", () => {
      const timeline = buildTimeline(testDates);
      const upcoming = getUpcomingDates(timeline, 1);
      expect(upcoming.length).toBe(1);
    });
  });

  describe("getPastDates", () => {
    it("returns only past dates", () => {
      const timeline = buildTimeline(testDates);
      const past = getPastDates(timeline);
      expect(past.every((d) => d.days_until < 0)).toBe(true);
    });
  });

  describe("groupTimelineByCategory", () => {
    it("groups correctly", () => {
      const timeline = buildTimeline(testDates);
      const grouped = groupTimelineByCategory(timeline);

      expect(grouped.get("event")?.length).toBe(1);
      expect(grouped.get("dues")?.length).toBe(1);
      expect(grouped.get("documents")?.length).toBe(1);
    });
  });
});

describe("Constants", () => {
  it("DATE_CATEGORIES has expected values", () => {
    expect(DATE_CATEGORIES).toContain("dues");
    expect(DATE_CATEGORIES).toContain("documents");
    expect(DATE_CATEGORIES).toContain("tickets");
    expect(DATE_CATEGORIES).toContain("event");
    expect(DATE_CATEGORIES).toContain("other");
  });

  it("PRICING_WINDOW_NAMES has expected values", () => {
    expect(PRICING_WINDOW_NAMES).toContain("early_bird");
    expect(PRICING_WINDOW_NAMES).toContain("regular");
    expect(PRICING_WINDOW_NAMES).toContain("late");
  });

  it("isShiftDraft returns true for unpublished shifts", () => {
    expect(isShiftDraft(false)).toBe(true);
    expect(isShiftDraft(null)).toBe(true);
    expect(isShiftDraft(true)).toBe(false);
  });

  it("isShiftPublished returns true only for published shifts", () => {
    expect(isShiftPublished(true)).toBe(true);
    expect(isShiftPublished(false)).toBe(false);
    expect(isShiftPublished(null)).toBe(false);
  });

  it("assertShiftCanPublish passes for valid shift", () => {
    expect(() =>
      assertShiftCanPublish({ title: "Kitchen Duty", date: "2026-08-25", start_time: "08:00", max_signups: 5 }),
    ).not.toThrow();
  });

  it("assertShiftCanPublish rejects shift without title", () => {
    expect(() =>
      assertShiftCanPublish({ title: null, date: "2026-08-25", start_time: "08:00", max_signups: 5 }),
    ).toThrow(ContractError);
  });

  it("assertShiftCanPublish rejects shift without date", () => {
    expect(() =>
      assertShiftCanPublish({ title: "Kitchen Duty", date: null, start_time: "08:00", max_signups: 5 }),
    ).toThrow(ContractError);
  });

  it("assertShiftCanPublish rejects shift without start_time", () => {
    expect(() =>
      assertShiftCanPublish({ title: "Kitchen Duty", date: "2026-08-25", start_time: null, max_signups: 5 }),
    ).toThrow(ContractError);
  });

  it("assertShiftCanPublish rejects shift with zero slots", () => {
    expect(() =>
      assertShiftCanPublish({ title: "Kitchen Duty", date: "2026-08-25", start_time: "08:00", max_signups: 0 }),
    ).toThrow(ContractError);
  });

  it("SHIFT_SIGNUP_STATUSES has expected values", () => {
    expect(SHIFT_SIGNUP_STATUSES).toContain("signed_up");
    expect(SHIFT_SIGNUP_STATUSES).toContain("confirmed");
    expect(SHIFT_SIGNUP_STATUSES).toContain("completed");
    expect(SHIFT_SIGNUP_STATUSES).toContain("no_show");
  });

  it("SHIFT_SIGNUP_TRANSITIONS has correct terminal state", () => {
    expect(SHIFT_SIGNUP_TRANSITIONS.completed).toEqual([]);
  });
});

// =============================================================================
// ADDITIONAL BRANCH COVERAGE TESTS
// =============================================================================

import { isCurrentlyInRange } from "./important-dates";

describe("assertShiftCanPublish — whitespace-only title", () => {
  it("rejects shift with whitespace-only title", () => {
    expect(() =>
      assertShiftCanPublish({ title: "   ", date: "2026-08-25", start_time: "08:00", max_signups: 5 }),
    ).toThrow(ContractError);
  });

  it("rejects shift with null max_signups", () => {
    expect(() =>
      assertShiftCanPublish({ title: "Kitchen Duty", date: "2026-08-25", start_time: "08:00", max_signups: null }),
    ).toThrow(ContractError);
  });
});

describe("assertValidShiftData — partial time fields", () => {
  it("accepts shift with only start_time (no end_time)", () => {
    expect(() =>
      assertValidShiftData({
        shift_date: "2025-08-25",
        start_time: "10:00",
        end_time: null,
        max_slots: 6,
        year: 2025,
      }),
    ).not.toThrow();
  });

  it("accepts shift with only end_time (no start_time)", () => {
    expect(() =>
      assertValidShiftData({
        shift_date: "2025-08-25",
        start_time: null,
        end_time: "13:00",
        max_slots: 6,
        year: 2025,
      }),
    ).not.toThrow();
  });
});

describe("assertValidImportantDateData — without notify_days_before", () => {
  it("accepts data without notify_days_before field", () => {
    expect(() =>
      assertValidImportantDateData({
        title: "Dues Deadline",
        date: "2025-06-01",
        category: "dues",
        year: 2025,
      }),
    ).not.toThrow();
  });

  it("accepts data with empty notify_days_before", () => {
    expect(() =>
      assertValidImportantDateData({
        title: "Dues Deadline",
        date: "2025-06-01",
        category: "dues",
        year: 2025,
        notify_days_before: [],
      }),
    ).not.toThrow();
  });
});

describe("assertValidShiftSignupTransition — null with invalid status", () => {
  it("throws when from is null and to is an invalid status", () => {
    // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
    expect(() => assertValidShiftSignupTransition(null, "bogus" as any)).toThrow(ContractError);
  });
});

describe("Shift Signup Transition — same-state early return", () => {
  it("allows same-state shift signup transition", () => {
    expect(() => assertValidShiftSignupTransition("signed_up", "signed_up")).not.toThrow();
    expect(() => assertValidShiftSignupTransition("completed", "completed")).not.toThrow();
    expect(() => assertValidShiftSignupTransition("no_show", "no_show")).not.toThrow();
  });
});

describe("isCurrentlyInRange", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2025, 5, 15, 12, 0, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns true when current time is within range", () => {
    expect(isCurrentlyInRange("2025-06-01T00:00:00Z", "2025-06-30T00:00:00Z")).toBe(true);
  });

  it("returns false when current time is before range", () => {
    expect(isCurrentlyInRange("2025-07-01T00:00:00Z", "2025-07-30T00:00:00Z")).toBe(false);
  });

  it("returns false when current time is after range", () => {
    expect(isCurrentlyInRange("2025-01-01T00:00:00Z", "2025-02-01T00:00:00Z")).toBe(false);
  });
});

describe("assertValidNotifyDays — days exceeding max", () => {
  it("rejects days above max", () => {
    expect(() => assertValidNotifyDays([REMINDER_CONSTRAINTS.maxDays + 1])).toThrow(ContractError);
  });
});

describe("assertValidTimestampRange — same time", () => {
  it("rejects when start equals end", () => {
    expect(() => assertValidTimestampRange("2025-06-01T10:00:00Z", "2025-06-01T10:00:00Z")).toThrow(ContractError);
  });
});

describe("calculateShiftDuration — minutes carry", () => {
  it("handles minute carry correctly (e.g. 10:45 to 12:15)", () => {
    // 12:15 - 10:45 = 1.5 hours
    expect(calculateShiftDuration("10:45", "12:15")).toBe(1.5);
  });
});

describe("getNextPricingWindow — sort comparator", () => {
  const MAR_1_NOON = new Date(2025, 2, 1, 12, 0, 0);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(MAR_1_NOON);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns the earliest future window when multiple exist", () => {
    const windows = [
      { name: "final", starts_at: "2025-06-01T00:00:00Z", ends_at: "2025-07-01T00:00:00Z" },
      { name: "late", starts_at: "2025-04-01T00:00:00Z", ends_at: "2025-06-01T00:00:00Z" },
      { name: "regular", starts_at: "2025-03-15T00:00:00Z", ends_at: "2025-04-01T00:00:00Z" },
    ];
    expect(getNextPricingWindow(windows)?.name).toBe("regular");
  });
});

describe("getPastDates — sort comparator", () => {
  const JUNE_15_NOON = new Date(2025, 5, 15, 12, 0, 0);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(JUNE_15_NOON);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns most recent past dates first when multiple past dates exist", () => {
    const dates = [
      { id: "1", title: "Old Event", date: "2025-06-01", category: "event" as const, is_visible: true },
      { id: "2", title: "Very Old Event", date: "2025-05-01", category: "event" as const, is_visible: true },
      { id: "3", title: "Recent Past", date: "2025-06-10", category: "event" as const, is_visible: true },
    ];
    const timeline = buildTimeline(dates);
    const past = getPastDates(timeline);
    // Most recent past first: June 10 (-5), June 1 (-14), May 1 (-45)
    expect(past[0].title).toBe("Recent Past");
    expect(past[1].title).toBe("Old Event");
    expect(past[2].title).toBe("Very Old Event");
  });
});
