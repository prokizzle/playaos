import "server-only";

import { dbAdmin } from "@playa-os/db/client";
import { givebutterWidgets } from "@playa-os/db/schema";
import { and, asc, eq, isNull } from "drizzle-orm";

import { getDuesTiers } from "@/lib/dues-tiers";

import { buildDuesTierOptions } from "./build-dues-tier-options";
import { buildWidgetSections, type GivebutterWidgetRow, type WidgetSection } from "./build-widget-sections";

/**
 * Load the configured Givebutter widgets + dues tiers for a camp/year and
 * assemble the per-category section view-models the admin page renders.
 */
export async function loadWidgetSettings(orgId: string, year: number, eventId?: string): Promise<WidgetSection[]> {
  const [widgetsRaw, duesTiers] = await Promise.all([
    dbAdmin
      .select()
      .from(givebutterWidgets)
      .where(
        eventId
          ? and(eq(givebutterWidgets.eventId, eventId), eq(givebutterWidgets.orgId, orgId))
          : and(
              isNull(givebutterWidgets.eventId),
              eq(givebutterWidgets.year, year),
              eq(givebutterWidgets.orgId, orgId),
            ),
      )
      .orderBy(asc(givebutterWidgets.category), asc(givebutterWidgets.tierKey)),
    getDuesTiers(year, orgId, eventId),
  ]);

  const widgets: GivebutterWidgetRow[] = widgetsRaw.map((w) => ({
    id: w.id,
    category: w.category,
    tier_key: w.tierKey,
    widget_id: w.widgetId,
    label: w.label,
    is_active: w.isActive,
    year: w.year ?? year,
  }));

  return buildWidgetSections(widgets, buildDuesTierOptions(duesTiers));
}
