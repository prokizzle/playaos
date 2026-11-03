import { and, eq, isNull, or, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";

interface ScopedDefinitionColumns {
  eventId: PgColumn;
  year: PgColumn;
}

/**
 * Which commitment / add-on definitions a member selection may use (ADR-129).
 *
 * Event path: the event's own definitions plus reusable organization definitions
 * (`event_id IS NULL AND year IS NULL`). This mirrors the
 * `enforce_member_{commitment,add_on}_definition_scope` triggers.
 * Annual path: that year's definitions only, never event-owned ones.
 */
export function definitionScope(
  table: ScopedDefinitionColumns,
  scope: { eventId?: string | null; year: number },
): SQL | undefined {
  if (scope.eventId) {
    return or(eq(table.eventId, scope.eventId), and(isNull(table.eventId), isNull(table.year)));
  }
  return and(eq(table.year, scope.year), isNull(table.eventId));
}

/**
 * Collapse event-path definitions to one effective definition per `name` (ADR-129).
 *
 * The event path may return an event-owned definition and a reusable organization
 * definition with the same name. Eligibility rules key values by name, so the
 * event-owned definition wins. The page and the save actions both use this, so
 * they cannot disagree. First-seen order is kept for display.
 */
export function effectiveDefinitionsByName<T extends { name: string; eventId: string | null }>(
  rows: readonly T[],
): T[] {
  const byName = new Map<string, T>();
  for (const row of rows) {
    const current = byName.get(row.name);
    if (!current || (current.eventId === null && row.eventId !== null)) byName.set(row.name, row);
  }
  const winners = new Set(byName.values());
  return rows.filter((row) => winners.has(row));
}
