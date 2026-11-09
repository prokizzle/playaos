import { and, eq, isNull, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

import type { RenderableEventScope } from "@/lib/request-event-scope";

import { currentDateInTz, resolveTimeZone } from "../important-dates/important-dates-helpers";

/**
 * The rows of an event-owned table that a dashboard scope covers (ADR-132): the event's rows on
 * the event path; on the annual path, the year's rows that no event has claimed. Callers still add
 * the table's `orgId` condition.
 */
export function scopedRows(scope: RenderableEventScope, eventId: AnyPgColumn, year: AnyPgColumn): SQL {
  return scope.kind === "event" ? eq(eventId, scope.event.id) : (and(eq(year, scope.year), isNull(eventId)) as SQL);
}

/** The scope's `year` / `eventId` pair, in the shape `applicationScopeCondition` takes. */
export function applicationScope(scope: RenderableEventScope): { year: number; eventId: string | null } {
  return { year: scope.year, eventId: scope.kind === "event" ? scope.event.id : null };
}

/**
 * Today's date for the scope: the event's own time zone when it has one, else the camp's. Never the
 * server's UTC date, which is already tomorrow on a Pacific-time evening.
 */
export function scopeToday(scope: RenderableEventScope, campTimeZone: string): string {
  const timeZone = scope.kind === "event" ? resolveTimeZone(scope.event.timezone, campTimeZone) : campTimeZone;
  return currentDateInTz(timeZone);
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Whole days from `today` to `startDate` (both `YYYY-MM-DD`), never negative. */
export function daysUntil(startDate: string, today: string): number {
  const diff = Date.parse(`${startDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`);
  return Number.isFinite(diff) ? Math.max(0, Math.round(diff / MS_PER_DAY)) : 0;
}
