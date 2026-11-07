import "server-only";

import { dbAdmin } from "@playa-os/db/client";
import { dailyHeadcount } from "@playa-os/db/schema";
import { getEventDailyPresence } from "@playa-os/portal-data/queries/event-logistics";
import { getEventPhaseBounds, shiftDays } from "@playa-os/portal-data/queries/event-phase";
import { and, eq, gte, lte } from "drizzle-orm";

import type { RenderableEventScope } from "@/lib/request-event-scope";

/** One day of the meals report: who is present and the dietary counts the table shows. */
export interface MealDayRow {
  dateValue: string;
  totalPresent: number;
  vegans: number;
  vegetarians: number;
  glutenFree: number;
}

/** Days before the burn start the Build Week bucket covers, and days after the burn end Strike covers. */
export const BUILD_WEEK_DAYS = 5;
export const STRIKE_DAYS = 7;

/** Inclusive "burn" dates the build/strike buckets are shifted from. */
export interface BurnWindow {
  start: string;
  end: string;
}

export type MealReportData = { status: "ready"; burn: BurnWindow; days: MealDayRow[] } | { status: "undated_event" };

interface HeadcountRow {
  dateValue: string | null;
  totalPresent: number | null;
  vegans: number | null;
  vegetarians: number | null;
  glutenFree: number | null;
}

function toMealDays(rows: HeadcountRow[]): MealDayRow[] {
  return rows.flatMap((row) =>
    row.dateValue
      ? [
          {
            dateValue: row.dateValue,
            totalPresent: row.totalPresent ?? 0,
            vegans: row.vegans ?? 0,
            vegetarians: row.vegetarians ?? 0,
            glutenFree: row.glutenFree ?? 0,
          },
        ]
      : [],
  );
}

/**
 * Daily headcounts plus the burn window for the rendered scope (ADR-132). The year always comes
 * from the scope, never the server clock.
 *
 * - event: the event's own start/end dates are the burn window. The rows cover the whole
 *   build..strike span (start-5 .. end+7) from a per-day presence query, not `event_daily_headcount`,
 *   which only spans the event dates plus its phases and so left the build and strike buckets empty.
 * - annual: the legacy `daily_headcount` view for `scope.year`, with the important-dates burn week.
 */
export async function loadMealReport(orgId: string, scope: RenderableEventScope): Promise<MealReportData> {
  if (scope.kind === "event") {
    const { startDate, endDate } = scope.event;
    // A dated year without event dates (legacy mapping only) has no window to bucket by.
    if (!startDate) return { status: "undated_event" };
    const burn = { start: startDate, end: endDate ?? startDate };
    // Population: confirmed + attending event participants with no role filter. The annual view
    // counted headcount-role members of the year, so event totals can differ by design.
    const rows = await getEventDailyPresence(
      orgId,
      scope.event.id,
      shiftDays(burn.start, -BUILD_WEEK_DAYS),
      shiftDays(burn.end, STRIKE_DAYS),
    );
    return { status: "ready", burn, days: toMealDays(rows) };
  }

  const [rows, burn] = await Promise.all([
    dbAdmin
      .select()
      .from(dailyHeadcount)
      .where(
        and(
          eq(dailyHeadcount.orgId, orgId),
          gte(dailyHeadcount.dateValue, `${scope.year}-01-01`),
          lte(dailyHeadcount.dateValue, `${scope.year}-12-31`),
        ),
      )
      .orderBy(dailyHeadcount.dateValue),
    getEventPhaseBounds(orgId, scope.year),
  ]);
  return { status: "ready", burn, days: toMealDays(rows) };
}
