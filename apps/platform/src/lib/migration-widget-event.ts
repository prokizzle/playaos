/**
 * Givebutter widgets carry the event of their camp year (playa-0i3qp.11.96, ADR-132). Waffles widgets
 * have only a year, and every event-scoped reader looks a widget up by `event_id`, so importing them
 * as event-less rows hides them once the year has an event. The importer resolves each source year
 * with the same year-only rule the readers use and attributes the rows the way the widget event
 * backfill (playa-0i3qp.11.95) does: `event_id` set, `year` kept as provenance.
 *
 * The attribution is applied to the final target rows, after the plan's column mappings, so no
 * mapping can drop or overwrite it; a plan that maps `event_id` itself is refused
 * (`assertNoWidgetEventMapping`). The writer rechecks each event under the org and event locks
 * inside the insert transaction and drops the rows of one archived since it was resolved.
 *
 * - one event in the year: the rows get its id; the event index then dedupes a tier it already has
 * - no event in the year: the rows stay annual (`event_id` NULL), as before
 * - several events, or the year's one event is archived (read-only): the year's rows are refused
 *   with a warning, never attached to a guessed or closed event
 */

import type { TableMapping } from "./migration-mapping-types";
import type { SourceRow, TargetRow } from "./migration-runner";

/** A year-only event lookup, shaped like `resolveYearOnlyEvent` from `@playa-os/db`. */
export type WidgetYearEventResolution =
  | { status: "matched"; event: { id: string; name: string; status: string } }
  | { status: "missing" }
  | { status: "ambiguous"; candidates: { name: string }[] };

export type ResolveWidgetYearEvent = (year: number) => Promise<WidgetYearEventResolution>;

// The range `resolveYearOnlyEvent` accepts; a year outside it stays on the row as imported and the
// target CHECK and readers treat it as any other annual year.
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;

function sourceYear(row: SourceRow): number | null {
  const year = Number(row.year);
  return row.year != null && Number.isInteger(year) && year >= MIN_YEAR && year <= MAX_YEAR ? year : null;
}

export function archivedEventWarning(year: number, eventName: string): string {
  return `Givebutter widgets for ${year} were not imported: its event ${eventName} is archived and read-only.`;
}

/** What to do with one year's widget rows. */
type YearDecision = { kind: "event"; eventId: string } | { kind: "annual" } | { kind: "refuse"; warning: string };

function decide(year: number, resolution: WidgetYearEventResolution): YearDecision {
  if (resolution.status === "missing") return { kind: "annual" };
  if (resolution.status === "ambiguous") {
    const names = resolution.candidates.map((c) => c.name).join(", ");
    return {
      kind: "refuse",
      warning: `Givebutter widgets for ${year} were not imported: ${year} has several events (${names}). Add them to the right event in widget settings.`,
    };
  }
  if (resolution.event.status === "archived")
    return { kind: "refuse", warning: archivedEventWarning(year, resolution.event.name) };
  return { kind: "event", eventId: resolution.event.id };
}

/** The rows to import and the event each one belongs to. */
export interface WidgetAttribution {
  /** Source rows of refused years dropped; the rows themselves are unchanged. */
  rows: SourceRow[];
  /** `event_id` per source row id: the year's event, or null for an annual row. */
  eventBySource: Map<string, string | null>;
  /** Year and name of each attributed event, for a warning when the write finds it archived. */
  events: Map<string, { year: number; name: string }>;
}

/**
 * Resolve source widget rows to their year's event, dropping the rows of a refused year. Each
 * distinct year is resolved once.
 */
export async function attributeWidgetEvents(
  rows: SourceRow[],
  resolveYearEvent: ResolveWidgetYearEvent | undefined,
  warnings: string[],
): Promise<WidgetAttribution> {
  if (!resolveYearEvent) throw new Error("Givebutter widget migration requires the year event lookup");
  const years = [...new Set(rows.map(sourceYear).filter((y): y is number => y !== null))];
  const decisions = new Map<number, YearDecision>();
  const events = new Map<string, { year: number; name: string }>();
  for (const year of years) {
    const resolution = await resolveYearEvent(year);
    const decision = decide(year, resolution);
    decisions.set(year, decision);
    if (decision.kind === "refuse") warnings.push(decision.warning);
    if (decision.kind === "event" && resolution.status === "matched")
      events.set(decision.eventId, { year, name: resolution.event.name });
  }

  const kept: SourceRow[] = [];
  const eventBySource = new Map<string, string | null>();
  for (const row of rows) {
    const year = sourceYear(row);
    const decision = year === null ? undefined : decisions.get(year);
    if (decision?.kind === "refuse") continue;
    kept.push(row);
    eventBySource.set(String(row.id), decision?.kind === "event" ? decision.eventId : null);
  }
  return { rows: kept, eventBySource, events };
}

/**
 * Both spellings of the widget's event column a target row can carry. The executor's toDrizzleRow
 * keeps a property-form key (`eventId`) over the DB-name key (`event_id`), so either one decides the
 * inserted event and the importer must own both.
 */
export const WIDGET_EVENT_COLUMNS: readonly string[] = ["event_id", "eventId"];

/**
 * Set a built target row's `event_id` from the attribution, over anything a mapping wrote, and drop
 * the `eventId` alias, which toDrizzleRow would otherwise insert in its place.
 */
export function withWidgetEvent(row: TargetRow, sourceId: string, attribution: WidgetAttribution): TargetRow {
  const { eventId: _alias, ...rest } = row;
  return { ...rest, event_id: attribution.eventBySource.get(sourceId) ?? null };
}

/**
 * Refuse a widget plan that maps `event_id` or its `eventId` alias (any column or FK remap reading or
 * writing either): the importer owns that column for this table.
 */
export function assertNoWidgetEventMapping(mapping: TableMapping): void {
  const isEvent = (column: unknown) => typeof column === "string" && WIDGET_EVENT_COLUMNS.includes(column);
  const touches = mapping.columns.some(
    (c) =>
      ("sourceColumn" in c && isEvent(c.sourceColumn)) ||
      ("targetColumn" in c && isEvent(c.targetColumn)) ||
      ("targetColumns" in c && (c.targetColumns as readonly string[]).some(isEvent)),
  );
  const remaps = mapping.fkRemaps.some((fk) => isEvent(fk.sourceColumn) || isEvent(fk.targetColumn));
  if (touches || remaps)
    throw new Error("givebutter_widgets.event_id is set by the importer from the camp year; remove its mapping");
}
