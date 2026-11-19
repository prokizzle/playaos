import type { Tx } from "@playa-os/db";
import { sql } from "drizzle-orm";

import { YEAR_EVENT_ARCHIVED } from "./camp-year-event-sync";

type Executor = Pick<Tx, "execute">;

/**
 * The event a camp year's rows belong to, by the year's migration mapping only (playa-0i3qp.11.5.13,
 * ADR-132). This is the one year-to-event rule the WAFW importer uses for every year-keyed table.
 *
 * - `mapped`: the year's `event_migration_mappings` camp_years row points at an event. Its status is
 *   returned so the caller can refuse an archived one.
 * - `blocked`: the year has a mapping row that is unresolved or excluded; `reason` is its blocker.
 *   Rows of the year are never attached to a guessed event. `archived` marks the blocker an archived
 *   event leaves (`camp_year_event_archived`): the year is closed, and no fix or re-run opens it.
 * - `missing`: the year has no mapping, so its rows stay annual. An event that only happens to be
 *   dated in the year does not count: start dates are not a mapping.
 *
 * More than one camp_years mapping row for the year is `blocked`, never resolved by row order.
 */
export type CampYearEventResolution =
  | { status: "mapped"; event: { id: string; name: string; status: string } }
  | { status: "blocked"; reason: string; archived?: true }
  | { status: "missing" };

export async function campYearEvent(tx: Executor, orgId: string, year: number): Promise<CampYearEventResolution> {
  const rows = await tx.execute<{
    status: string;
    blocking_reason: string | null;
    event_id: string | null;
    event_name: string | null;
    event_status: string | null;
  }>(sql`
    SELECT m.status, m.blocking_reason, e.id AS event_id, e.name AS event_name, e.status AS event_status
      FROM public.event_migration_mappings m
      LEFT JOIN public.events e ON e.org_id = m.org_id AND e.id = m.target_event_id
     WHERE m.source_table = 'camp_years' AND m.org_id = ${orgId} AND m.source_key = ${String(year)}
     LIMIT 2`);
  const [row] = rows;
  if (!row) return { status: "missing" };
  if (rows.length > 1) return { status: "blocked", reason: "camp_year_event_mapping_duplicated" };
  if (row.status === "mapped" && row.event_id && row.event_name && row.event_status) {
    return { status: "mapped", event: { id: row.event_id, name: row.event_name, status: row.event_status } };
  }
  if (row.blocking_reason === YEAR_EVENT_ARCHIVED)
    return { status: "blocked", reason: YEAR_EVENT_ARCHIVED, archived: true };
  return { status: "blocked", reason: row.blocking_reason ?? "camp_year_event_mapping_unresolved" };
}
