import { annualRows } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { importantDates } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

import { getEventDateBounds } from "../shifts/utils";

function toIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** US Labor Day (first Monday of September) for a year, as YYYY-MM-DD (UTC). */
export function laborDay(year: number): string {
  const sept1 = new Date(Date.UTC(year, 8, 1)); // month 8 = September
  const daysUntilMonday = (1 - sept1.getUTCDay() + 7) % 7; // 0 = Sun … 1 = Mon
  return toIso(new Date(Date.UTC(year, 8, 1 + daysUntilMonday)));
}

/**
 * Default Burning Man event-week bounds when an org hasn't set its own event dates: the burn
 * runs from the Sunday ~8 days before Labor Day through Labor Day (Mon). e.g. 2026 → Aug 30–Sep 7.
 */
export function defaultEventPhaseBounds(year: number): { start: string; end: string } {
  const end = laborDay(year);
  const start = new Date(`${end}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - 8);
  return { start: toIso(start), end };
}

/** Add (or subtract, with a negative delta) whole days to a YYYY-MM-DD date (UTC). */
export function shiftDays(iso: string, delta: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`shiftDays: invalid date "${iso}" (expected YYYY-MM-DD)`);
  }
  d.setUTCDate(d.getUTCDate() + delta);
  return toIso(d);
}

/**
 * Inclusive event-phase (burn week) date bounds for an org + year. Prefers the org's own
 * `event` important dates (honoring multi-day `end_date`); falls back to a Labor-Day-derived
 * burn week when none are set. Replaces the old hardcoded Aug 25–Sep 1 approximation (PLA-941).
 */
export async function getEventPhaseBounds(orgId: string, year: number): Promise<{ start: string; end: string }> {
  const rows = await dbAdmin
    .select({ date: importantDates.date, endDate: importantDates.endDate, category: importantDates.category })
    .from(importantDates)
    .where(and(eq(importantDates.orgId, orgId), annualRows(importantDates, year)));

  const { start, end } = getEventDateBounds(rows);
  return start && end ? { start, end } : defaultEventPhaseBounds(year);
}
