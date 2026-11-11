import { annualRows } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { dailyHeadcount, eventDailyHeadcount, inventoryItems, menuItems, tasks, vendors } from "@playa-os/db/schema";
import { and, asc, eq, isNull, type SQL } from "drizzle-orm";

import type { RenderableEventScope } from "@/lib/request-event-scope";

import { shelterScopeWhere, toShelterScope } from "../shelters/shelter-scope";

/**
 * Row filters for the Ops Binder export of a rendered scope (ADR-132, playa-0i3qp.11.2.16). Each
 * reads the scope, never the server clock or the active-year lookup.
 *
 * Event-tagged tables (menu items, shelters, tasks, headcount) read the selected event's rows, so a
 * second event in the same year never reaches the packet. The annual path keeps the year-keyed
 * filters it always had. Vendors and inventory carry no event and stay annual (the scope's year),
 * as bookkeeping lists do.
 */
export function menuScopeWhere(orgId: string, scope: RenderableEventScope): SQL {
  return (
    scope.kind === "event"
      ? and(eq(menuItems.orgId, orgId), eq(menuItems.eventId, scope.event.id))
      : and(eq(menuItems.orgId, orgId), annualRows(menuItems, scope.year))
  ) as SQL;
}

export function shelterExportWhere(scope: RenderableEventScope): SQL {
  return shelterScopeWhere(toShelterScope(scope));
}

export function taskScopeWhere(orgId: string, scope: RenderableEventScope): SQL {
  return (
    scope.kind === "event"
      ? and(eq(tasks.orgId, orgId), eq(tasks.eventId, scope.event.id))
      : and(eq(tasks.orgId, orgId), eq(tasks.year, scope.year), isNull(tasks.eventId))
  ) as SQL;
}

export function vendorScopeWhere(orgId: string, scope: RenderableEventScope): SQL {
  return and(eq(vendors.orgId, orgId), eq(vendors.year, scope.year)) as SQL;
}

export function inventoryScopeWhere(orgId: string, scope: RenderableEventScope): SQL {
  return and(eq(inventoryItems.orgId, orgId), eq(inventoryItems.year, scope.year)) as SQL;
}

/** The headcount matrix: the event's own projection, or the org's camp-year `daily_headcount`. */
export async function scopeHeadcounts(orgId: string, scope: RenderableEventScope) {
  if (scope.kind === "event") {
    return dbAdmin
      .select({
        dateValue: eventDailyHeadcount.dateValue,
        totalPresent: eventDailyHeadcount.totalPresent,
        vegans: eventDailyHeadcount.vegans,
        vegetarians: eventDailyHeadcount.vegetarians,
        glutenFree: eventDailyHeadcount.glutenFree,
        dairyFree: eventDailyHeadcount.dairyFree,
        nutAllergies: eventDailyHeadcount.nutAllergies,
      })
      .from(eventDailyHeadcount)
      .where(and(eq(eventDailyHeadcount.orgId, orgId), eq(eventDailyHeadcount.eventId, scope.event.id)))
      .orderBy(asc(eventDailyHeadcount.dateValue));
  }
  // daily_headcount is keyed off the org's active camp year (PLA-942); the annual token is only
  // accepted for that year, so it is the scope's year.
  return dbAdmin
    .select({
      dateValue: dailyHeadcount.dateValue,
      totalPresent: dailyHeadcount.totalPresent,
      vegans: dailyHeadcount.vegans,
      vegetarians: dailyHeadcount.vegetarians,
      glutenFree: dailyHeadcount.glutenFree,
      dairyFree: dailyHeadcount.dairyFree,
      nutAllergies: dailyHeadcount.nutAllergies,
    })
    .from(dailyHeadcount)
    .where(eq(dailyHeadcount.orgId, orgId))
    .orderBy(asc(dailyHeadcount.dateValue));
}
