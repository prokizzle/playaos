import { dbAdmin } from "@playa-os/db/client";
import { givebutterIntegrations, givebutterWidgets } from "@playa-os/db/schema";
import type { WidgetConfig } from "@playa-os/portal-data/contracts";
import type { ResolvedReadScope } from "@playa-os/portal-data/org/resolved-read-scope";
import { and, eq, isNull } from "drizzle-orm";

/** Widgets in the rendered scope: the event's own, or the camp year's annual (`event_id IS NULL`) ones. */
function widgetScope(scope: ResolvedReadScope) {
  return scope.kind === "event"
    ? eq(givebutterWidgets.eventId, scope.eventId)
    : and(eq(givebutterWidgets.year, scope.year), isNull(givebutterWidgets.eventId));
}

/**
 * The active Givebutter widgets and widget account for the pay-rv-fees page, in the scope it
 * rendered (ADR-132). An event reads only its own widgets: legacy event-less widgets were given
 * their event by the playa-0i3qp.11.95 backfill.
 */
export async function loadRvFeeWidgets(
  orgId: string,
  scope: ResolvedReadScope,
): Promise<{ widgets: WidgetConfig[]; givebutterAccountId: string | null }> {
  const [integration, rows] = await Promise.all([
    dbAdmin.query.givebutterIntegrations.findFirst({
      where: and(eq(givebutterIntegrations.orgId, orgId), eq(givebutterIntegrations.isActive, true)),
      columns: { widgetAccountId: true },
    }),
    dbAdmin
      .select({
        id: givebutterWidgets.id,
        category: givebutterWidgets.category,
        tierKey: givebutterWidgets.tierKey,
        widgetId: givebutterWidgets.widgetId,
        label: givebutterWidgets.label,
        isActive: givebutterWidgets.isActive,
        year: givebutterWidgets.year,
      })
      .from(givebutterWidgets)
      .where(and(eq(givebutterWidgets.isActive, true), eq(givebutterWidgets.orgId, orgId), widgetScope(scope))),
  ]);

  const widgets: WidgetConfig[] = rows.map((w) => ({
    id: w.id,
    category: w.category as WidgetConfig["category"],
    tier_key: w.tierKey,
    widget_id: w.widgetId,
    label: w.label ?? null,
    is_active: w.isActive,
    // An event widget carries no year of its own; it belongs to the rendered year.
    year: w.year ?? scope.year,
  }));
  return { widgets, givebutterAccountId: integration?.widgetAccountId ?? null };
}
