import { dbAdmin } from "@playa-os/db/client";
import { givebutterWidgets } from "@playa-os/db/schema";
import { resolveEventScope } from "@playa-os/portal-data/org/event-scope";
import { and, asc, eq, isNull, type SQL } from "drizzle-orm";

/** The widgets the embed reads: one event's, or a camp year's annual (event-less) widgets. */
export type DuesWidgetScope = { kind: "event"; eventId: string } | { kind: "annual"; year: number };

export interface EmbedDuesWidget {
  tierKey: string;
  widgetId: string;
  label: string | null;
}

/**
 * Resolve the embed's widget scope from the org's active camp year by the shared ADR-132 rule:
 * the year's sole event, else the annual path. No active year, an invalid year, or a year with
 * several events (the public embed has no way to choose) reads no widgets. The clock is never read.
 * The sole event must be published: this endpoint is unauthenticated, so a draft's checkout must not
 * render before publication (ADR-128), and an archived event is read-only and takes no new payments.
 */
export async function resolveDuesWidgetScope(
  orgId: string,
  activeYear: number | null,
): Promise<DuesWidgetScope | null> {
  if (activeYear === null) return null;
  const resolution = await resolveEventScope({ orgId, year: activeYear });
  if (resolution.status === "annual") return { kind: "annual", year: resolution.year };
  if (resolution.status !== "event" || resolution.event.status !== "published") return null;
  return { kind: "event", eventId: resolution.event.id };
}

/**
 * Rows in the scope. Org and category filters are the caller's. A backfilled main event reads only
 * its own widgets: the backfill (20261110230000, playa-0i3qp.11.95) moved its source year's
 * event-less rows onto it.
 */
export function duesWidgetScopeCondition(scope: DuesWidgetScope): SQL {
  if (scope.kind === "annual") {
    return and(eq(givebutterWidgets.year, scope.year), isNull(givebutterWidgets.eventId)) as SQL;
  }
  return eq(givebutterWidgets.eventId, scope.eventId);
}

/**
 * Active dues widgets for the org's resolved scope, ordered by tier. Empty when no scope resolves.
 * Each scope has at most one row per (category, tier): `givebutter_widgets_event_category_tier_key`
 * for an event, `givebutter_widgets_legacy_category_tier_year_key` for an annual year.
 */
export async function loadEmbedDuesWidgets(orgId: string, activeYear: number | null): Promise<EmbedDuesWidget[]> {
  const scope = await resolveDuesWidgetScope(orgId, activeYear);
  if (!scope) return [];
  return dbAdmin
    .select({
      tierKey: givebutterWidgets.tierKey,
      widgetId: givebutterWidgets.widgetId,
      label: givebutterWidgets.label,
    })
    .from(givebutterWidgets)
    .where(
      and(
        eq(givebutterWidgets.orgId, orgId),
        eq(givebutterWidgets.category, "dues"),
        eq(givebutterWidgets.isActive, true),
        duesWidgetScopeCondition(scope),
      ),
    )
    .orderBy(asc(givebutterWidgets.tierKey));
}
