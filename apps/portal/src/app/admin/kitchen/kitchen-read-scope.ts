import { getEventDailyHeadcount } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { dailyHeadcount, importantDates } from "@playa-os/db/schema";
import { eventRowScope } from "@playa-os/portal-data/kitchen/scope";
import { and, type Column, eq, gte, lte, type SQL, sql } from "drizzle-orm";

import { eventRowScopeOf } from "@/lib/event-row-scope";
import type { RenderableEventScope } from "@/lib/request-event-scope";

/** A kitchen-side table that carries both scope columns: menu items, daily notes, important dates. */
interface KitchenScopedTable {
  eventId: Column;
  year: Column;
}

/**
 * The rows a rendered scope owns (ADR-132): an event's rows, or on the annual path the year's
 * event-less rows. Event rows never leak into the annual view, nor another event's rows into this
 * one. Callers still add the table's `orgId` condition.
 */
export function kitchenRowScope(table: KitchenScopedTable, scope: RenderableEventScope): SQL {
  return eventRowScope(table, eventRowScopeOf(scope));
}

/**
 * The important dates a rendered scope owns. `important_dates.event_id` has no backfill yet, so on
 * the event path a legacy row (no event) still belongs to the event when this event's camp-year
 * provenance maps its year, the rule admin teams and the bulk gates use (ADR-128). A same-year event
 * with no provenance row never sees it. The annual path is `kitchenRowScope`.
 */
export function importantDateScope(orgId: string, scope: RenderableEventScope): SQL {
  if (scope.kind !== "event") return kitchenRowScope(importantDates, scope);
  return sql`(${importantDates.eventId} = ${scope.event.id} OR (${importantDates.eventId} IS NULL AND EXISTS (
    SELECT 1 FROM legacy_camp_year_details lcy
    WHERE lcy.org_id = ${orgId} AND lcy.event_id = ${scope.event.id} AND lcy.source_year = ${importantDates.year}
  )))`;
}

/** `?eventId=` for links between kitchen pages, so the next page renders the same event; empty on the annual path. */
export function kitchenScopeQuery(scope: RenderableEventScope): string {
  return scope.kind === "event" ? `?eventId=${encodeURIComponent(scope.event.id)}` : "";
}

/** What the page is planning for: the event's name, or the annual year. */
export function kitchenScopeLabel(scope: RenderableEventScope): string {
  return scope.kind === "event" ? scope.event.name : String(scope.year);
}

/** One day of headcount and dietary counts, the shape both the event and annual sources share. */
export interface KitchenHeadcountRow {
  dateValue: string | null;
  totalPresent: number | null;
  /** Present plus a pro-rata share of attendees with unknown travel dates; size food on this. */
  projectedPresent: number | null;
  vegans: number | null;
  vegetarians: number | null;
  glutenFree: number | null;
  dairyFree: number | null;
  nutAllergies: number | null;
}

/**
 * Daily headcount for the rendered scope. The event path counts the event's own participations; the
 * annual path keeps the legacy member-year view, bounded to the scope's year rather than the clock's.
 */
export async function loadKitchenHeadcounts(
  orgId: string,
  scope: RenderableEventScope,
): Promise<KitchenHeadcountRow[]> {
  if (scope.kind === "event") return getEventDailyHeadcount(orgId, scope.event.id);
  return dbAdmin
    .select()
    .from(dailyHeadcount)
    .where(
      and(
        eq(dailyHeadcount.orgId, orgId),
        gte(dailyHeadcount.dateValue, `${scope.year}-01-01`),
        lte(dailyHeadcount.dateValue, `${scope.year}-12-31`),
      ),
    )
    .orderBy(dailyHeadcount.dateValue);
}
