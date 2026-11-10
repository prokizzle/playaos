import { dbAdmin } from "@playa-os/db/client";
import { givebutterWidgets, legacyCampYearDetails } from "@playa-os/db/schema";
import { resolveEventScope } from "@playa-os/portal-data/org/event-scope";
import { and, eq, isNull, or, type SQL } from "drizzle-orm";

/** The widgets the embed reads: one event's, or a camp year's annual (event-less) widgets. */
export type DuesWidgetScope =
  | { kind: "event"; eventId: string; legacySourceYear: number | null }
  | { kind: "annual"; year: number };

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

  const legacy = await dbAdmin.query.legacyCampYearDetails.findFirst({
    where: and(eq(legacyCampYearDetails.orgId, orgId), eq(legacyCampYearDetails.eventId, resolution.event.id)),
    columns: { sourceYear: true },
  });
  return { kind: "event", eventId: resolution.event.id, legacySourceYear: legacy?.sourceYear ?? null };
}

/** Rows in the scope. Org and category filters are the caller's. */
export function duesWidgetScopeCondition(scope: DuesWidgetScope): SQL {
  if (scope.kind === "annual") {
    return and(eq(givebutterWidgets.year, scope.year), isNull(givebutterWidgets.eventId)) as SQL;
  }
  const forEvent = eq(givebutterWidgets.eventId, scope.eventId);
  if (scope.legacySourceYear === null) return forEvent;
  // Transitional (playa-0i3qp.11.95): a backfilled main event still owns its source year's
  // event-less widgets until the backfill sets their event_id. Remove this branch once it has run.
  return or(
    forEvent,
    and(isNull(givebutterWidgets.eventId), eq(givebutterWidgets.year, scope.legacySourceYear)),
  ) as SQL;
}

type ScopedWidgetRow = EmbedDuesWidget & { eventId: string | null; isActive: boolean };

/**
 * One active widget per tier, ordered by tier for a stable response. The event's own row wins over a
 * legacy one before inactive rows drop out, so disabling the event's widget for a tier does not bring
 * back its legacy counterpart.
 */
export function preferEventWidgets(rows: ScopedWidgetRow[]): EmbedDuesWidget[] {
  const byTier = new Map<string, ScopedWidgetRow>();
  for (const row of rows) {
    const current = byTier.get(row.tierKey);
    if (!current || (current.eventId === null && row.eventId !== null)) byTier.set(row.tierKey, row);
  }
  return [...byTier.values()]
    .filter((row) => row.isActive)
    .sort((a, b) => a.tierKey.localeCompare(b.tierKey))
    .map(({ tierKey, widgetId, label }) => ({ tierKey, widgetId, label }));
}

/** Active dues widgets for the org's resolved scope. Empty when no scope resolves. Inactive rows are
 * read so they still take their tier from a legacy row (preferEventWidgets). */
export async function loadEmbedDuesWidgets(orgId: string, activeYear: number | null): Promise<EmbedDuesWidget[]> {
  const scope = await resolveDuesWidgetScope(orgId, activeYear);
  if (!scope) return [];
  const rows = await dbAdmin
    .select({
      tierKey: givebutterWidgets.tierKey,
      widgetId: givebutterWidgets.widgetId,
      label: givebutterWidgets.label,
      eventId: givebutterWidgets.eventId,
      isActive: givebutterWidgets.isActive,
    })
    .from(givebutterWidgets)
    .where(
      and(eq(givebutterWidgets.orgId, orgId), eq(givebutterWidgets.category, "dues"), duesWidgetScopeCondition(scope)),
    );
  return preferEventWidgets(rows);
}
