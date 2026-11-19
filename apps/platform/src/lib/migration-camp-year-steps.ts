/**
 * When the runner may write imported camp-year rows (playa-0i3qp.11.5.16, playa-0i3qp.11.5.13).
 *
 * Rows wait for applications. A camp-year row's created participation takes its status from the
 * member's application decision. Written before applications land, it would become
 * `legacy_unknown`, be mapped, and never be revisited by a later applications retry. So a year's
 * camp-year rows are written only when every table that writes applications finished `done` in this
 * run, or nothing retryable is left for that year: every source row it would write for the year is in
 * the id map or one it never imports ({@link campYearsWaitingYears}).
 *
 * Nothing about this is persisted: the answer is recomputed from the source rows and
 * `migration_id_map` on every run. The importer never completes, publishes or archives a year, so
 * there is no completion step to gate.
 */

import type { FanoutMapping, MappingPlan, TableMapping } from "./migration-mapping-types";
import { importableSourceRows, type RunnerPorts, type SourceRow, type TableResult } from "./migration-runner";
import { deriveFanoutYear } from "./migration-transforms";
import { mappedYearOf, type RefusedYears } from "./migration-year-event";

export const APPLICATIONS_PENDING_REASON =
  "applications have not finished importing for the year, and a participation's status comes from the member's application. Re-run applications, then camp years";

/** Map key for a fan-out target: keyed by the *parent member* source id (one fan-out per member). */
export const fanoutKey = (f: FanoutMapping): string => `fanout:${f.targetTable}`;

/** The year a fan-out row of `source` carries, or null when it is underivable. */
export function fanoutYear(source: SourceRow): number | null {
  return deriveFanoutYear({
    year_joined: source.year_joined as number | string | null,
    created_at: source.created_at as string | null,
  });
}

/**
 * The plan's tables that write applications, enabled or not: the applications mapping itself, and
 * every table whose fan-out targets applications (a profiles to applications fan-out, say). A
 * disabled one still counts, so turning applications off cannot release the camp-year rows.
 */
export function applicationProducers(plan: MappingPlan): TableMapping[] {
  return plan.tables.filter(
    (t) => t.targetTable === "applications" || (t.fanouts ?? []).some((f) => f.targetTable === "applications"),
  );
}

/**
 * The years whose camp-year rows must wait, each with why. A producer that finished `done` in this
 * run left nothing retryable, so it releases every year. Any other (incomplete, errored, cancelled,
 * disabled, or left out by `only`) holds each year with a source row it would import and has not
 * mapped: a row it left for a re-run (an unresolved FK, a held year) holds its year until that re-run
 * writes it, because a camp-year row written first would create its participation as
 * `legacy_unknown` and the re-run never revisits it. Only the rows it never imports release a year:
 * those the plan filters out or a row transform drops ({@link importableSourceRows}), the same rows
 * finalize does not count as pending. A closed year (`refusedYears`, `closed`) never waits: its rows
 * are final (`year_closed`), so nothing is left to hold for it.
 */
export async function campYearsWaitingYears(
  plan: MappingPlan,
  results: readonly TableResult[],
  ports: RunnerPorts,
  refusedYears: RefusedYears,
): Promise<Map<number, string>> {
  const waiting = new Map<number, string>();
  for (const producer of applicationProducers(plan)) {
    const thisRun = results.find(
      (t) => t.targetTable === producer.targetTable && t.sourceTable === producer.sourceTable,
    );
    if (thisRun?.status === "done") continue;
    for (const year of await unmappedApplicationYears(producer, ports)) {
      if (!refusedYears.get(year)?.closed) waiting.set(year, APPLICATIONS_PENDING_REASON);
    }
  }
  return waiting;
}

/** The years with a source row `producer` imports applications for and has not mapped. */
async function unmappedApplicationYears(producer: TableMapping, ports: RunnerPorts): Promise<Set<number>> {
  const rows = importableSourceRows(producer, await ports.readSource(producer.sourceTable));
  const years = new Set<number>();
  if (producer.targetTable === "applications") {
    const mapped = await ports.loadLookup(producer.idMapKey ?? producer.sourceTable);
    const yearOf = mappedYearOf(producer);
    for (const row of rows) {
      const year = integerYear(yearOf(row));
      if (year !== null && !mapped.has(String(row.id))) years.add(year);
    }
  }
  for (const fanout of producer.fanouts ?? []) {
    if (fanout.targetTable !== "applications") continue;
    const mapped = await ports.loadLookup(fanoutKey(fanout));
    for (const row of rows) {
      if (row[fanout.sourceColumn] == null || mapped.has(String(row.id))) continue;
      const year = fanoutYear(row);
      if (year !== null) years.add(year);
    }
  }
  return years;
}

function integerYear(value: unknown): number | null {
  const year = Number(value);
  return value != null && value !== "" && Number.isInteger(year) ? year : null;
}
