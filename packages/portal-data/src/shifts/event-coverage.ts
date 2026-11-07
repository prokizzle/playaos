/**
 * Shift coverage for one selected event: each shift's filled and open seats, and which shifts are
 * still uncovered. The summary counts are computed from the same filtered rows the coverage list
 * shows, so a headline number always matches its drilldown.
 *
 * Legacy signups can keep a NULL event_id after their parent shift moved to an event. They join
 * through the event-owned parent shift, exactly as `event_shift_coverage_summary` does
 * (20261101130000_align_legacy_event_shift_signups.sql).
 *
 * Reads through dbAdmin; the caller authorizes the organizer for this org and event.
 */

import { hasShiftStarted, SHIFT_TIMEZONE } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { shiftSignups, shifts, shiftTypes } from "@playa-os/db/schema";
import { and, asc, eq, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";

export interface EventCoverageScope {
  orgId: string;
  eventId: string;
}

export interface EventShiftCoverageRow {
  shiftId: string;
  shiftTypeName: string;
  shiftDate: string;
  startTime: string | null;
  endTime: string | null;
  isPublished: boolean;
  /** NULL means no limit: never counted as open seats. */
  maxSlots: number | null;
  filledSeats: number;
  waitlistedSignups: number;
  /** Seats left on a limited shift; NULL for a shift with no limit. */
  openSeats: number | null;
  /** The shift has started in the event's timezone. */
  started: boolean;
  /** Published, not started, limited and with at least one open seat. */
  uncovered: boolean;
}

export const EVENT_COVERAGE_VIEWS = ["all", "uncovered", "unpublished", "unlimited", "started"] as const;
export type EventCoverageView = (typeof EVENT_COVERAGE_VIEWS)[number];

const coverageViewSchema = z.enum(EVENT_COVERAGE_VIEWS).catch("all");

/** Parse the coverage `view` search param; anything unknown shows every shift. */
export function parseEventCoverageView(value: unknown): EventCoverageView {
  return coverageViewSchema.parse(Array.isArray(value) ? value[0] : value);
}

interface CoverageQueryRow {
  shiftId: string;
  shiftTypeName: string;
  shiftDate: string;
  startTime: string | null;
  endTime: string | null;
  isPublished: boolean | null;
  maxSlots: number | null;
  filledSeats: number;
  waitlistedSignups: number;
}

/** Derive open seats, start state and coverage for one shift. */
export function toEventShiftCoverageRow(row: CoverageQueryRow, timeZone: string, now: Date): EventShiftCoverageRow {
  const isPublished = row.isPublished === true;
  const openSeats = row.maxSlots === null ? null : Math.max(row.maxSlots - row.filledSeats, 0);
  const started = hasShiftStarted({ shiftDate: row.shiftDate, startTime: row.startTime, timeZone }, now);
  return {
    ...row,
    isPublished,
    openSeats,
    started,
    uncovered: isPublished && !started && openSeats !== null && openSeats > 0,
  };
}

/**
 * Every shift of one event with its seat counts. `timeZone` is the event's timezone; a draft
 * without one falls back to the shift policy default.
 */
export async function loadEventShiftCoverage(
  scope: EventCoverageScope,
  timeZone: string | null,
  now = new Date(),
): Promise<EventShiftCoverageRow[]> {
  const { orgId, eventId } = scope;
  const active = sql`${shiftSignups.id} IS NOT NULL AND ${shiftSignups.canceledAt} IS NULL`;
  const rows = await dbAdmin
    .select({
      shiftId: shifts.id,
      shiftTypeName: shiftTypes.name,
      shiftDate: shifts.shiftDate,
      startTime: shifts.startTime,
      endTime: shifts.endTime,
      isPublished: shifts.isPublished,
      maxSlots: shifts.maxSlots,
      filledSeats: sql<number>`count(*) FILTER (WHERE ${active} AND ${shiftSignups.waitlistedAt} IS NULL)::int`.mapWith(
        Number,
      ),
      waitlistedSignups:
        sql<number>`count(*) FILTER (WHERE ${active} AND ${shiftSignups.waitlistedAt} IS NOT NULL)::int`.mapWith(
          Number,
        ),
    })
    .from(shifts)
    .innerJoin(shiftTypes, and(eq(shiftTypes.orgId, orgId), eq(shiftTypes.id, shifts.shiftTypeId)))
    .leftJoin(
      shiftSignups,
      and(
        eq(shiftSignups.orgId, orgId),
        eq(shiftSignups.shiftId, shifts.id),
        or(eq(shiftSignups.eventId, shifts.eventId), isNull(shiftSignups.eventId)),
      ),
    )
    .where(and(eq(shifts.orgId, orgId), eq(shifts.eventId, eventId)))
    .groupBy(shifts.id, shiftTypes.name)
    .orderBy(asc(shifts.shiftDate), asc(shifts.startTime), asc(shifts.id));

  const zone = timeZone ?? SHIFT_TIMEZONE;
  return rows.map((row) => toEventShiftCoverageRow(row, zone, now));
}

const VIEW_PREDICATES: Record<EventCoverageView, (row: EventShiftCoverageRow) => boolean> = {
  all: () => true,
  uncovered: (row) => row.uncovered,
  unpublished: (row) => !row.isPublished,
  unlimited: (row) => row.maxSlots === null,
  started: (row) => row.started,
};

export function filterEventShiftCoverage(
  rows: readonly EventShiftCoverageRow[],
  view: EventCoverageView,
): EventShiftCoverageRow[] {
  return rows.filter(VIEW_PREDICATES[view]);
}

export interface EventShiftCoverageSummary {
  totalShifts: number;
  publishedShifts: number;
  unpublishedShifts: number;
  /** Shifts with no seat limit, shown on their own and never in open seats. */
  unlimitedShifts: number;
  startedShifts: number;
  /** Active, non-waitlisted signups on every shift of the event. */
  filledSeats: number;
  waitlistedSignups: number;
  uncoveredShifts: number;
  /** Open seats on uncovered shifts only. */
  openSeats: number;
}

/** Headline coverage counts, each one the size (or seat sum) of its drilldown view. */
export function summarizeEventShiftCoverage(rows: readonly EventShiftCoverageRow[]): EventShiftCoverageSummary {
  const uncovered = filterEventShiftCoverage(rows, "uncovered");
  const unpublished = filterEventShiftCoverage(rows, "unpublished").length;
  return {
    totalShifts: rows.length,
    publishedShifts: rows.length - unpublished,
    unpublishedShifts: unpublished,
    unlimitedShifts: filterEventShiftCoverage(rows, "unlimited").length,
    startedShifts: filterEventShiftCoverage(rows, "started").length,
    filledSeats: rows.reduce((sum, row) => sum + row.filledSeats, 0),
    waitlistedSignups: rows.reduce((sum, row) => sum + row.waitlistedSignups, 0),
    uncoveredShifts: uncovered.length,
    openSeats: uncovered.reduce((sum, row) => sum + (row.openSeats ?? 0), 0),
  };
}
