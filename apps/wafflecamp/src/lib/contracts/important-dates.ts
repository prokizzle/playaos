/**
 * Design by Contract: Important Dates
 *
 * Defines business rules for:
 * - Important date categories and validation
 * - Pricing windows (early bird, regular, late)
 * - Reminder/notification scheduling
 * - Date range and timeline validation
 * - Shift scheduling rules
 */

import { ContractError, requires } from "./index";

// =============================================================================
// IMPORTANT DATE CATEGORIES
// =============================================================================

/**
 * Categories for important dates
 * - dues: Payment-related deadlines
 * - documents: Document submission deadlines
 * - tickets: Ticket-related dates (sale, transfer deadlines)
 * - event: Generic event milestones (gate opens, etc.) — catch-all
 * - meeting: Pre-camp meetings (all-hands, virgin orientation, etc.)
 * - burn: Official Burning Man burn dates (Man burn, Temple burn)
 * - on_playa: Camp-specific events on playa (Fancy Dinner, theme nights, etc.)
 * - other: Miscellaneous dates
 */
export const DATE_CATEGORIES = [
  "dues",
  "documents",
  "tickets",
  "event",
  "meeting",
  "burn",
  "on_playa",
  "other",
] as const;
export type DateCategory = (typeof DATE_CATEGORIES)[number];

/**
 * Assert valid date category
 */
export function assertValidDateCategory(category: string): asserts category is DateCategory {
  if (!DATE_CATEGORIES.includes(category as DateCategory)) {
    throw new ContractError(
      `Invalid date category: ${category}. Must be one of: ${DATE_CATEGORIES.join(", ")}`,
      "precondition",
    );
  }
}

/**
 * Human-readable display labels. Used by the admin form dropdown and the
 * member-facing widget so snake_case slugs (`on_playa`) render as proper
 * English ("On Playa"). Single source — do not duplicate in components.
 */
export const CATEGORY_LABELS: Record<DateCategory, string> = {
  dues: "Dues",
  documents: "Documents",
  tickets: "Tickets",
  event: "Event",
  meeting: "Meeting",
  burn: "Burn",
  on_playa: "On Playa",
  other: "Other",
};

/**
 * Category display colors (for UI consistency). DaisyUI badge classes.
 */
export const CATEGORY_COLORS: Record<DateCategory, string> = {
  dues: "badge-primary",
  documents: "badge-secondary",
  tickets: "badge-error",
  event: "badge-outline",
  meeting: "badge-info",
  burn: "badge-warning",
  on_playa: "badge-accent",
  other: "badge-ghost",
};

/**
 * Category priority for sorting (lower = higher priority).
 * Payment / admin obligations come first, then specific event types in
 * user-facing importance order (burn > on_playa > meeting), then generic
 * event, then other.
 */
export const CATEGORY_PRIORITY: Record<DateCategory, number> = {
  dues: 1,
  tickets: 2,
  documents: 3,
  burn: 4,
  on_playa: 5,
  meeting: 6,
  event: 7,
  other: 8,
};

// =============================================================================
// IMPORTANT DATE VALIDATION
// =============================================================================

/**
 * Important date constraints
 */
export const IMPORTANT_DATE_CONSTRAINTS = {
  titleMaxLength: 100,
  descriptionMaxLength: 500,
  minYear: 2020,
  maxYear: 2100,
} as const;

/**
 * Assert valid important date title
 */
export function assertValidDateTitle(title: string): void {
  requires(title.trim().length > 0, "Date title cannot be empty");
  requires(
    title.length <= IMPORTANT_DATE_CONSTRAINTS.titleMaxLength,
    `Date title is too long (max ${IMPORTANT_DATE_CONSTRAINTS.titleMaxLength} characters)`,
  );
}

/**
 * Assert valid important date description
 */
export function assertValidDateDescription(description: string | null): void {
  if (description === null || description === "") return;
  requires(
    description.length <= IMPORTANT_DATE_CONSTRAINTS.descriptionMaxLength,
    `Date description is too long (max ${IMPORTANT_DATE_CONSTRAINTS.descriptionMaxLength} characters)`,
  );
}

/**
 * Assert valid year
 */
export function assertValidYear(year: number): void {
  requires(
    year >= IMPORTANT_DATE_CONSTRAINTS.minYear && year <= IMPORTANT_DATE_CONSTRAINTS.maxYear,
    `Year must be between ${IMPORTANT_DATE_CONSTRAINTS.minYear} and ${IMPORTANT_DATE_CONSTRAINTS.maxYear}`,
  );
}

/**
 * Important date data for validation
 */
export interface ImportantDateData {
  title: string;
  description?: string | null;
  date: string;
  category: DateCategory;
  year: number;
  is_visible?: boolean;
  notify_days_before?: number[];
}

/**
 * Validate complete important date data
 */
export function assertValidImportantDateData(data: ImportantDateData): void {
  assertValidDateTitle(data.title);
  assertValidDateDescription(data.description ?? null);
  assertValidDateCategory(data.category);
  assertValidYear(data.year);
  assertValidDateString(data.date);

  if (data.notify_days_before) {
    assertValidNotifyDays(data.notify_days_before);
  }
}

// =============================================================================
// DATE STRING VALIDATION
// =============================================================================

/**
 * Assert valid ISO date string (YYYY-MM-DD)
 */
export function assertValidDateString(dateStr: string): void {
  const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
  requires(dateRegex.test(dateStr), `Invalid date format: ${dateStr}. Expected YYYY-MM-DD`);

  const parsed = new Date(dateStr);
  requires(!Number.isNaN(parsed.getTime()), `Invalid date: ${dateStr}`);
}

/**
 * Assert valid ISO timestamp string
 */
export function assertValidTimestamp(timestamp: string): void {
  const parsed = new Date(timestamp);
  requires(!Number.isNaN(parsed.getTime()), `Invalid timestamp: ${timestamp}`);
}

/**
 * Parse date string to Date object (in local timezone)
 */
export function parseDate(dateStr: string): Date {
  assertValidDateString(dateStr);
  // Parse as local time by appending T00:00:00
  // This avoids timezone issues where YYYY-MM-DD is parsed as UTC
  return new Date(`${dateStr}T00:00:00`);
}

/**
 * Get year from date string
 */
export function getYearFromDate(dateStr: string): number {
  assertValidDateString(dateStr);
  // Extract year directly from string to avoid timezone issues
  return Number.parseInt(dateStr.substring(0, 4), 10);
}

// =============================================================================
// REMINDER/NOTIFICATION RULES
// =============================================================================

/**
 * Reminder constraints
 */
export const REMINDER_CONSTRAINTS = {
  minDays: 0,
  maxDays: 365,
  maxReminders: 10,
} as const;

/**
 * Assert valid reminder days array
 */
export function assertValidNotifyDays(days: number[]): void {
  requires(
    days.length <= REMINDER_CONSTRAINTS.maxReminders,
    `Too many reminders (max ${REMINDER_CONSTRAINTS.maxReminders})`,
  );

  for (const day of days) {
    requires(Number.isInteger(day), `Reminder days must be integers, got: ${day}`);
    requires(
      day >= REMINDER_CONSTRAINTS.minDays && day <= REMINDER_CONSTRAINTS.maxDays,
      `Reminder days must be between ${REMINDER_CONSTRAINTS.minDays} and ${REMINDER_CONSTRAINTS.maxDays}`,
    );
  }
}

/**
 * Parse notify days from comma-separated string
 */
export function parseNotifyDays(input: string): number[] {
  if (!input.trim()) return [];

  const days = input
    .split(",")
    .map((d) => Number.parseInt(d.trim(), 10))
    .filter((n) => !Number.isNaN(n));

  assertValidNotifyDays(days);
  return days.sort((a, b) => b - a); // Sort descending (furthest reminder first)
}

/**
 * Get upcoming reminder dates for an important date
 */
export function getUpcomingReminders(eventDate: string, notifyDaysBefore: number[]): Date[] {
  const event = parseDate(eventDate);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return notifyDaysBefore
    .map((days) => {
      const reminder = new Date(event);
      reminder.setDate(reminder.getDate() - days);
      return reminder;
    })
    .filter((date) => date >= today && date <= event)
    .sort((a, b) => a.getTime() - b.getTime());
}

/**
 * Check if a reminder should be sent today
 */
export function shouldSendReminderToday(eventDate: string, notifyDaysBefore: number[]): boolean {
  // Use daysUntil for consistency
  const daysUntilEvent = daysUntil(eventDate);
  return notifyDaysBefore.includes(daysUntilEvent);
}

// =============================================================================
// DATE TIMELINE RULES
// =============================================================================

/**
 * Calculate days until a date
 */
export function daysUntil(dateStr: string): number {
  const target = parseDate(dateStr);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  target.setHours(0, 0, 0, 0);

  // Use round instead of ceil to handle floating point precision
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

/**
 * Check if date is in the past
 */
export function isDatePast(dateStr: string): boolean {
  return daysUntil(dateStr) < 0;
}

/**
 * Check if date is today
 */
export function isDateToday(dateStr: string): boolean {
  return daysUntil(dateStr) === 0;
}

/**
 * Check if date is in the future
 */
export function isDateFuture(dateStr: string): boolean {
  return daysUntil(dateStr) > 0;
}

/**
 * Get date urgency level
 */
export function getDateUrgency(dateStr: string): "past" | "today" | "imminent" | "soon" | "upcoming" | "future" {
  const days = daysUntil(dateStr);

  if (days < 0) return "past";
  if (days === 0) return "today";
  if (days <= 3) return "imminent";
  if (days <= 7) return "soon";
  if (days <= 30) return "upcoming";
  return "future";
}

/**
 * Format days until for display
 */
export function formatDaysUntil(dateStr: string): string {
  const days = daysUntil(dateStr);

  if (days < 0) {
    const absDays = Math.abs(days);
    return absDays === 1 ? "1 day ago" : `${absDays} days ago`;
  }
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return `In ${days} days`;
}

// =============================================================================
// DATE RANGE VALIDATION
// =============================================================================

/**
 * Assert end date is after start date
 */
export function assertValidDateRange(startDate: string, endDate: string): void {
  const start = parseDate(startDate);
  const end = parseDate(endDate);

  requires(end >= start, `End date (${endDate}) must be on or after start date (${startDate})`);
}

/**
 * Assert timestamp range is valid
 */
export function assertValidTimestampRange(startsAt: string, endsAt: string): void {
  assertValidTimestamp(startsAt);
  assertValidTimestamp(endsAt);

  const start = new Date(startsAt);
  const end = new Date(endsAt);

  requires(end > start, `End time must be after start time`);
}

/**
 * Check if a date falls within a range
 */
export function isDateInRange(dateStr: string, startDate: string, endDate: string): boolean {
  const date = parseDate(dateStr);
  const start = parseDate(startDate);
  const end = parseDate(endDate);

  return date >= start && date <= end;
}

/**
 * Check if a timestamp falls within a range
 */
export function isTimestampInRange(timestamp: string, startsAt: string, endsAt: string): boolean {
  const ts = new Date(timestamp);
  const start = new Date(startsAt);
  const end = new Date(endsAt);

  return ts >= start && ts <= end;
}

/**
 * Check if current time is within a range
 */
export function isCurrentlyInRange(startsAt: string, endsAt: string): boolean {
  const now = new Date();
  const start = new Date(startsAt);
  const end = new Date(endsAt);

  return now >= start && now <= end;
}

// =============================================================================
// PRICING WINDOW RULES
// =============================================================================

/**
 * Common pricing window names
 */
export const PRICING_WINDOW_NAMES = ["early_bird", "regular", "late", "final"] as const;
export type PricingWindowName = (typeof PRICING_WINDOW_NAMES)[number];

/**
 * Pricing window data
 */
export interface PricingWindowData {
  name: string;
  fee_tier_id: string;
  starts_at: string;
  ends_at: string;
  base_amount: number;
  min_amount?: number | null;
  max_amount?: number | null;
  year: number;
}

/**
 * Pricing amount constraints
 */
export const PRICING_CONSTRAINTS = {
  minAmount: 0,
  maxAmount: 100000,
} as const;

/**
 * Assert valid pricing amount
 */
export function assertValidPricingAmount(amount: number): void {
  requires(
    amount >= PRICING_CONSTRAINTS.minAmount && amount <= PRICING_CONSTRAINTS.maxAmount,
    `Amount must be between $${PRICING_CONSTRAINTS.minAmount} and $${PRICING_CONSTRAINTS.maxAmount}`,
  );
}

/**
 * Assert min/max amounts are consistent
 */
export function assertValidMinMaxAmounts(baseAmount: number, minAmount: number | null, maxAmount: number | null): void {
  assertValidPricingAmount(baseAmount);

  if (minAmount !== null) {
    assertValidPricingAmount(minAmount);
    requires(minAmount <= baseAmount, `Minimum amount ($${minAmount}) cannot exceed base amount ($${baseAmount})`);
  }

  if (maxAmount !== null) {
    assertValidPricingAmount(maxAmount);
    requires(
      maxAmount >= baseAmount,
      `Maximum amount ($${maxAmount}) cannot be less than base amount ($${baseAmount})`,
    );
  }

  if (minAmount !== null && maxAmount !== null) {
    requires(maxAmount >= minAmount, `Maximum amount ($${maxAmount}) cannot be less than minimum ($${minAmount})`);
  }
}

/**
 * Validate complete pricing window data
 */
export function assertValidPricingWindowData(data: PricingWindowData): void {
  requires(data.name.trim().length > 0, "Pricing window name cannot be empty");
  assertValidTimestampRange(data.starts_at, data.ends_at);
  assertValidYear(data.year);
  assertValidMinMaxAmounts(data.base_amount, data.min_amount ?? null, data.max_amount ?? null);
}

/**
 * Assert pricing windows don't overlap for same fee tier
 */
export function assertNonOverlappingWindows(
  existingWindows: Array<{ starts_at: string; ends_at: string; id?: string }>,
  newWindow: { starts_at: string; ends_at: string; id?: string },
): void {
  const newStart = new Date(newWindow.starts_at);
  const newEnd = new Date(newWindow.ends_at);

  for (const existing of existingWindows) {
    // Skip if comparing same window (for updates)
    if (newWindow.id && existing.id === newWindow.id) continue;

    const existingStart = new Date(existing.starts_at);
    const existingEnd = new Date(existing.ends_at);

    // Check for overlap
    const overlaps = newStart < existingEnd && newEnd > existingStart;
    if (overlaps) {
      throw new ContractError("Pricing windows cannot overlap", "precondition");
    }
  }
}

/**
 * Get current pricing window from list
 */
export function getCurrentPricingWindow<T extends { starts_at: string; ends_at: string }>(windows: T[]): T | null {
  for (const window of windows) {
    if (isCurrentlyInRange(window.starts_at, window.ends_at)) {
      return window;
    }
  }

  return null;
}

/**
 * Get next pricing window from list
 */
export function getNextPricingWindow<T extends { starts_at: string; ends_at: string }>(windows: T[]): T | null {
  const now = new Date();

  const futureWindows = windows
    .filter((w) => new Date(w.starts_at) > now)
    .sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime());

  return futureWindows[0] ?? null;
}

// =============================================================================
// SHIFT DATE/TIME RULES
// =============================================================================

/**
 * Shift time constraints
 */
export const SHIFT_TIME_CONSTRAINTS = {
  minDurationHours: 1,
  maxDurationHours: 12,
  defaultDurationHours: 3,
} as const;

/**
 * Assert valid time string (HH:MM or HH:MM:SS)
 */
export function assertValidTimeString(timeStr: string): void {
  const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d)?$/;
  requires(timeRegex.test(timeStr), `Invalid time format: ${timeStr}. Expected HH:MM or HH:MM:SS`);
}

/**
 * Calculate shift duration in hours
 */
export function calculateShiftDuration(startTime: string, endTime: string): number {
  assertValidTimeString(startTime);
  assertValidTimeString(endTime);

  const [startHour, startMin] = startTime.split(":").map(Number);
  const [endHour, endMin] = endTime.split(":").map(Number);

  let hours = endHour - startHour;
  let minutes = endMin - startMin;

  if (minutes < 0) {
    hours -= 1;
    minutes += 60;
  }

  // Handle overnight shifts
  if (hours < 0) {
    hours += 24;
  }

  return hours + minutes / 60;
}

/**
 * Assert valid shift duration
 */
export function assertValidShiftDuration(startTime: string, endTime: string): void {
  const duration = calculateShiftDuration(startTime, endTime);

  requires(
    duration >= SHIFT_TIME_CONSTRAINTS.minDurationHours,
    `Shift must be at least ${SHIFT_TIME_CONSTRAINTS.minDurationHours} hour(s)`,
  );
  requires(
    duration <= SHIFT_TIME_CONSTRAINTS.maxDurationHours,
    `Shift cannot exceed ${SHIFT_TIME_CONSTRAINTS.maxDurationHours} hours`,
  );
}

/**
 * Shift data for validation
 */
export interface ShiftData {
  shift_date: string;
  start_time?: string | null;
  end_time?: string | null;
  max_slots: number;
  year: number;
}

/**
 * Shift slot constraints
 */
export const SHIFT_SLOT_CONSTRAINTS = {
  minSlots: 1,
  maxSlots: 50,
  defaultSlots: 6,
} as const;

/**
 * Assert valid shift slot count
 */
export function assertValidShiftSlots(maxSlots: number): void {
  requires(
    Number.isInteger(maxSlots) && maxSlots >= SHIFT_SLOT_CONSTRAINTS.minSlots,
    `Max slots must be at least ${SHIFT_SLOT_CONSTRAINTS.minSlots}`,
  );
  requires(maxSlots <= SHIFT_SLOT_CONSTRAINTS.maxSlots, `Max slots cannot exceed ${SHIFT_SLOT_CONSTRAINTS.maxSlots}`);
}

/**
 * Validate complete shift data
 */
export function assertValidShiftData(data: ShiftData): void {
  assertValidDateString(data.shift_date);
  assertValidYear(data.year);
  assertValidShiftSlots(data.max_slots);

  if (data.start_time && data.end_time) {
    assertValidShiftDuration(data.start_time, data.end_time);
  }
}

// =============================================================================
// SHIFT SIGNUP STATUS STATE MACHINE
// =============================================================================

/**
 * Shift signup statuses — canonical definition lives in shift-signup.ts
 */
import { SHIFT_SIGNUP_STATUSES, type ShiftSignupStatus } from "./shift-signup";

export { SHIFT_SIGNUP_STATUSES, type ShiftSignupStatus };

/**
 * Valid status transitions
 *
 * signed_up -> confirmed (admin confirms)
 * signed_up -> completed (shift done)
 * signed_up -> no_show (member didn't show)
 * confirmed -> completed (shift done)
 * confirmed -> no_show (member didn't show)
 * confirmed -> signed_up (un-confirm)
 */
export const SHIFT_SIGNUP_TRANSITIONS: Record<ShiftSignupStatus, ShiftSignupStatus[]> = {
  signed_up: ["confirmed", "completed", "no_show"],
  confirmed: ["signed_up", "completed", "no_show"],
  completed: [], // Terminal state
  no_show: ["signed_up"], // Can be corrected
};

/**
 * Check if status transition is valid
 */
export function isValidShiftSignupTransition(from: ShiftSignupStatus, to: ShiftSignupStatus): boolean {
  if (from === to) return true;
  return SHIFT_SIGNUP_TRANSITIONS[from].includes(to);
}

/**
 * Assert status transition is valid
 */
export function assertValidShiftSignupTransition(from: ShiftSignupStatus | null, to: ShiftSignupStatus): void {
  if (from === null) {
    if (!SHIFT_SIGNUP_STATUSES.includes(to)) {
      throw new ContractError(`Invalid shift signup status: ${to}`, "precondition");
    }
    return;
  }

  if (from === to) return;

  if (!isValidShiftSignupTransition(from, to)) {
    throw new ContractError(`Invalid shift signup status transition from '${from}' to '${to}'`, "precondition");
  }
}

/**
 * Assert valid shift signup status
 */
export function assertValidShiftSignupStatus(status: string): asserts status is ShiftSignupStatus {
  if (!SHIFT_SIGNUP_STATUSES.includes(status as ShiftSignupStatus)) {
    throw new ContractError(
      `Invalid shift signup status: ${status}. Must be one of: ${SHIFT_SIGNUP_STATUSES.join(", ")}`,
      "precondition",
    );
  }
}

// =============================================================================
// SHIFT PUBLISHED STATE
// =============================================================================

/**
 * Assert a shift can be published (has required fields for member visibility).
 * Shifts must have a title, date, start_time, and at least one slot to be published.
 */
export function assertShiftCanPublish(shift: {
  title: string | null;
  date: string | null;
  start_time: string | null;
  max_signups: number | null;
}): void {
  requires(!!shift.title?.trim(), "Shift must have a title to be published");
  requires(!!shift.date, "Shift must have a date to be published");
  requires(!!shift.start_time, "Shift must have a start time to be published");
  requires((shift.max_signups ?? 0) > 0, "Shift must have at least one signup slot to be published");
}

/**
 * Check if a shift is in draft (unpublished) state
 */
export function isShiftDraft(isPublished: boolean | null): boolean {
  return !isPublished;
}

/**
 * Check if a shift is published and visible to members
 */
export function isShiftPublished(isPublished: boolean | null): boolean {
  return isPublished === true;
}

// =============================================================================
// TIMELINE SUMMARY
// =============================================================================

/**
 * Important date summary for timeline display
 */
export interface TimelineDate {
  id: string;
  title: string;
  date: string;
  category: DateCategory;
  days_until: number;
  urgency: ReturnType<typeof getDateUrgency>;
}

/**
 * Build timeline from important dates
 */
export function buildTimeline(
  dates: Array<{ id: string; title: string; date: string; category: string; is_visible?: boolean }>,
): TimelineDate[] {
  return dates
    .filter((d) => d.is_visible !== false)
    .map((d) => ({
      id: d.id,
      title: d.title,
      date: d.date,
      category: d.category as DateCategory,
      days_until: daysUntil(d.date),
      urgency: getDateUrgency(d.date),
    }))
    .sort((a, b) => {
      // Sort by date first
      const dateDiff = a.days_until - b.days_until;
      if (dateDiff !== 0) return dateDiff;

      // Then by category priority
      return CATEGORY_PRIORITY[a.category] - CATEGORY_PRIORITY[b.category];
    });
}

/**
 * Get upcoming dates from timeline
 */
export function getUpcomingDates(timeline: TimelineDate[], limit = 5): TimelineDate[] {
  return timeline.filter((d) => d.days_until >= 0).slice(0, limit);
}

/**
 * Get past dates from timeline
 */
export function getPastDates(timeline: TimelineDate[], limit = 5): TimelineDate[] {
  return timeline
    .filter((d) => d.days_until < 0)
    .sort((a, b) => b.days_until - a.days_until) // Most recent first
    .slice(0, limit);
}

/**
 * Group timeline by category
 */
export function groupTimelineByCategory(timeline: TimelineDate[]): Map<DateCategory, TimelineDate[]> {
  const grouped = new Map<DateCategory, TimelineDate[]>();

  for (const date of timeline) {
    const existing = grouped.get(date.category) ?? [];
    existing.push(date);
    grouped.set(date.category, existing);
  }

  return grouped;
}
