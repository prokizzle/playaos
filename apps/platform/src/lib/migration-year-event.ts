/**
 * Year-keyed tables carry the event of their camp year (playa-0i3qp.11.96, playa-0i3qp.11.5.13,
 * ADR-132). WAFW rows have only a year, and every event-scoped reader looks a row up by `event_id`,
 * so importing them as event-less rows hides them once the year has an event. The importer resolves
 * each source year with one rule, the year's camp-year mapping (`campYearEvent`), and attributes the
 * rows the way the backfill runners do: `event_id` set, `year` kept as provenance.
 *
 * The attribution is applied to the final target rows, after the plan's column mappings, so no
 * mapping can drop or overwrite it; a plan that maps `event_id` itself is refused
 * (`assertNoEventMapping`). The writer rechecks each event under the org and event locks inside the
 * insert transaction and drops the rows of one archived since it was resolved. Under the year-ownership
 * lock it also re-reads each row's year mapping and drops the rows of a year whose event changed since
 * (`changedYears`), so a year mapped mid-run never gets annual rows with an id-map entry.
 *
 * - the year maps to a live event: the rows get its id
 * - the year has no mapping: the rows stay annual (`event_id` NULL). An event merely dated in the year
 *   is not a mapping, so it does not claim them.
 * - the year's opening was refused this run, its mapping is unresolved, or its event is archived: the
 *   year's rows are refused with one warning per table and year, never attached to a guessed event
 *
 * Some year-keyed tables stay annual by rule ({@link ANNUAL_ONLY_TABLES}): the importer writes them
 * with `event_id` NULL whatever the plan says.
 */

import type { CampYearEventResolution } from "@playa-os/portal-data/settings/camp-year-event";

import { applyColumns } from "./migration-columns";
import { consumedSourceColumns } from "./migration-consumed-columns";
import type { TableMapping, TargetTableName } from "./migration-mapping-types";
import { inheritsEvent } from "./migration-participation";
import type { SourceRow, TargetRow } from "./migration-runner";
import { canonicalRowFor } from "./migration-target-schema";

/** Tables whose rows take their camp year's event, with the name a warning uses for them. */
export const YEAR_EVENT_TABLES: Readonly<Partial<Record<TargetTableName, string>>> = {
  applications: "Applications",
  fee_tiers: "Fee tiers",
  givebutter_widgets: "Givebutter widgets",
  important_dates: "Important dates",
  shifts: "Shifts",
  sap_allocations: "SAP allocations",
  sap_day_allocations: "SAP day allocations",
  // Group B, member-keyed: the member's participation decides the row (`migration-participation`).
  bike_rentals: "Bike rentals",
  fee_assignments: "Fee assignments",
  sap_assignments: "SAP assignments",
  scholarships: "Scholarships",
  shelter_payer_requests: "Shelter payer requests",
  shelters: "Shelters",
};

/**
 * Tables the importer writes annual by rule (approved plan, playa-0i3qp.11.5.13): meetings and
 * documents may be organization-wide or reusable across events, a broadcast is a record of a send,
 * and a dues line follows its fee tier (see `attributeTierEvents`).
 */
export const ANNUAL_ONLY_TABLES: ReadonlySet<TargetTableName> = new Set([
  "documents",
  "dues_payments",
  "email_broadcasts",
  "meetings",
]);

export function isYearEventTable(table: TargetTableName): boolean {
  return YEAR_EVENT_TABLES[table] !== undefined;
}

/** The importer decides the table's `event_id`: from the year, by rule, or by the parent's trigger. */
export function ownsEventColumn(table: TargetTableName): boolean {
  return isYearEventTable(table) || ANNUAL_ONLY_TABLES.has(table) || inheritsEvent(table);
}

export type ResolveYearEvent = (year: number) => Promise<CampYearEventResolution>;

/**
 * Why a year's rows are not imported, and whether that can change. `closed`: the year is finalized in
 * PlayaOS or its event is archived, and PlayaOS archives or finalizes an imported year only after
 * finalize verified it, so finalize never asks for these rows and no re-run writes them. Any other
 * refusal (a missing or blocked camp-year mapping) is fixed by the org, and finalize counts its rows.
 */
export interface YearRefusal {
  reason: string;
  closed: boolean;
}

/** Why each refused year's rows are not imported, for every table this run. */
export type RefusedYears = ReadonlyMap<number, YearRefusal>;

// The source years the importer looks up in the camp-year mapping (`campYearEvent`); a year outside
// it stays on the row as imported and the target CHECK and readers treat it as any other annual year.
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;

function toYear(value: unknown): number | null {
  const year = Number(value);
  return value != null && Number.isInteger(year) && year >= MIN_YEAR && year <= MAX_YEAR ? year : null;
}

/** Reads the year a source row will have on its target row. */
export type YearOf = (row: SourceRow) => unknown;

const sourceYearColumn: YearOf = (row) => row.year;

function writesYear(column: TableMapping["columns"][number]): boolean {
  if ("targetColumns" in column) return (column.targetColumns as readonly string[]).includes("year");
  return "targetColumn" in column && column.targetColumn === "year";
}

/**
 * The target row's `year` as the runner writes it: the plan's one mapping onto `year`, applied with
 * the runner's own column transform (`applyColumns`). With no mapping onto `year`, the source `year`
 * auto-copies unless a mapping consumes it, and then the target row has no year. Throws only when
 * two mappings write `year`, so no single year can be read.
 */
export function targetYearOf(mapping: TableMapping): YearOf {
  const writes = mapping.columns.filter(writesYear);
  if (writes.length > 1) throw new Error(`${mapping.targetTable}.year has more than one mapping`);
  const write = writes[0];
  if (!write) {
    // The runner's own rule: a value map reads `year` without consuming it, so it still auto-copies.
    return consumedSourceColumns(mapping).has("year") ? () => null : sourceYearColumn;
  }
  return (row) => applyColumns([write], row, "").year;
}

/** The mappings onto `year` a camp year's event can be attributed through. */
const ATTRIBUTABLE_YEAR_KINDS: ReadonlySet<string> = new Set(["rename", "copy", "constant"]);

/**
 * {@link targetYearOf} for a table whose rows attach to their camp year's event. A mapping onto
 * `year` other than a rename, copy or constant (a value map, a split, a generator) is refused, so a
 * row is never attributed to the wrong year's event.
 */
export function mappedYearOf(mapping: TableMapping): YearOf {
  const writes = mapping.columns.filter(writesYear);
  const write = writes.length === 1 ? writes[0] : undefined;
  if (write && !ATTRIBUTABLE_YEAR_KINDS.has(write.kind))
    throw new Error(
      `${mapping.targetTable}.year is mapped with ${write.kind}, which the importer cannot attribute to its camp year's event; map it from a source column or a constant`,
    );
  return targetYearOf(mapping);
}

/** How `attributeYearEvents` reads a row's year and uses a year's event. */
export interface AttributionOptions {
  /** The row's target year; defaults to the source `year` column. */
  yearOf?: YearOf;
  /**
   * An {@link ANNUAL_ONLY_TABLES} table: a year is still resolved, so an unresolved or archived one
   * is refused as for any table, but accepted rows are written with `event_id` NULL.
   */
  annualOnly?: boolean;
}

function labelOf(table: TargetTableName): string {
  return YEAR_EVENT_TABLES[table] ?? table;
}

/** The warning for rows of `table` and `year` that were not imported. */
export function yearRefusalWarning(table: TargetTableName, year: number, count: number, reason: string): string {
  return `${labelOf(table)} for ${year} were not imported (${count} row(s)): ${reason}.`;
}

export function archivedReason(eventName: string): string {
  return `its event ${eventName} is archived and read-only`;
}

/** What to do with one year's rows. */
type YearDecision = { kind: "event"; eventId: string } | { kind: "annual" } | ({ kind: "refuse" } & YearRefusal);

function decide(resolution: CampYearEventResolution): YearDecision {
  if (resolution.status === "missing") return { kind: "annual" };
  // An archived event's blocker closes the year, as an archived mapped event does: no re-run opens it.
  if (resolution.status === "blocked" && resolution.archived)
    return { kind: "refuse", reason: "its camp year's event is archived and read-only", closed: true };
  if (resolution.status === "blocked")
    return { kind: "refuse", reason: `its camp year has no usable event (${resolution.reason})`, closed: false };
  if (resolution.event.status === "archived")
    return { kind: "refuse", reason: archivedReason(resolution.event.name), closed: true };
  return { kind: "event", eventId: resolution.event.id };
}

/** Why `resolution`'s year cannot take rows, or null when it can (`missing` imports annual). */
export function refusalOfResolution(resolution: CampYearEventResolution): YearRefusal | null {
  const decision = decide(resolution);
  return decision.kind === "refuse" ? { reason: decision.reason, closed: decision.closed } : null;
}

/** The rows to import and the event each one belongs to. */
export interface YearAttribution {
  table: TargetTableName;
  /** Source rows of refused years dropped; the rows themselves are unchanged. */
  rows: SourceRow[];
  /** `event_id` per source row id: the year's event, or null for an annual row. */
  eventBySource: Map<string, string | null>;
  /**
   * The event whose archive state decides each source row: its year's event, also for an annual-only
   * row written with `event_id` NULL, so the write rechecks it under lock. Null for an unmapped year.
   */
  guardBySource: Map<string, string | null>;
  /** Year and name of each attributed event, for a warning when the write finds it archived. */
  events: Map<string, { year: number; name: string }>;
  /**
   * Each kept row's source year, by source row id (null when the row has none). A row dropped after
   * attribution is named under this year, whatever event it was written to.
   */
  yearBySource: Map<string, number | null>;
  /** Rows of refused years dropped, split by whether their year is closed ({@link YearRefusal}). */
  refusedRows: { closed: number; open: number };
}

/**
 * Resolve source rows to their year's event, dropping the rows of a refused year with one warning
 * per year. Each distinct year is resolved once; a year refused when the run opened its camp years
 * (`refusedYears`) is never resolved.
 */
export async function attributeYearEvents(
  table: TargetTableName,
  rows: SourceRow[],
  resolveYearEvent: ResolveYearEvent | undefined,
  refusedYears: RefusedYears,
  warnings: string[],
  options: AttributionOptions = {},
): Promise<YearAttribution> {
  if (!resolveYearEvent) throw new Error(`${labelOf(table)} migration requires the camp year event lookup`);
  const yearOf = options.yearOf ?? sourceYearColumn;
  const rowYear = (row: SourceRow) => toYear(yearOf(row));
  const years = [...new Set(rows.map(rowYear).filter((y): y is number => y !== null))];
  const decisions = new Map<number, YearDecision>();
  const events = new Map<string, { year: number; name: string }>();
  for (const year of years) {
    const refused = refusedYears.get(year);
    if (refused) {
      decisions.set(year, { kind: "refuse", ...refused });
      continue;
    }
    const resolution = await resolveYearEvent(year);
    const decision = decide(resolution);
    decisions.set(year, decision);
    if (decision.kind === "event" && resolution.status === "mapped")
      events.set(decision.eventId, { year, name: resolution.event.name });
  }

  const kept: SourceRow[] = [];
  const eventBySource = new Map<string, string | null>();
  const guardBySource = new Map<string, string | null>();
  const yearBySource = new Map<string, number | null>();
  const refusedCounts = new Map<number, number>();
  for (const row of rows) {
    const year = rowYear(row);
    const decision = year === null ? undefined : decisions.get(year);
    if (year !== null && decision?.kind === "refuse") {
      refusedCounts.set(year, (refusedCounts.get(year) ?? 0) + 1);
      continue;
    }
    kept.push(row);
    const guard = decision?.kind === "event" ? decision.eventId : null;
    guardBySource.set(String(row.id), guard);
    yearBySource.set(String(row.id), year);
    eventBySource.set(String(row.id), options.annualOnly ? null : guard);
  }
  const refusedRowYears = [...refusedCounts.keys()].sort((a, b) => a - b);
  const refusedRows = { closed: 0, open: 0 };
  for (const year of refusedRowYears) {
    const decision = decisions.get(year);
    const count = refusedCounts.get(year) ?? 0;
    if (decision?.kind !== "refuse") continue;
    warnings.push(yearRefusalWarning(table, year, count, decision.reason));
    if (decision.closed) refusedRows.closed += count;
    else refusedRows.open += count;
  }
  return { table, rows: kept, eventBySource, guardBySource, events, yearBySource, refusedRows };
}

/**
 * The events the write rechecks for each row, in row order: the row's own event, its year guard
 * (`guardBySource`), which differ for an annual-only row or a dues line on its tier's event, and any
 * event a check cleared from the row (`extra`, e.g. the tier's event of a row kept annual).
 */
export function rowGuardEvents(
  attribution: YearAttribution,
  rows: readonly TargetRow[],
  sourceIds: readonly string[],
  extra: readonly (readonly string[] | undefined)[] = [],
): (string | null)[][] {
  return rows.map((row, i) => {
    const own = typeof row.event_id === "string" ? row.event_id : null;
    const sourceId = sourceIds[i];
    const guard = sourceId === undefined ? null : (attribution.guardBySource.get(sourceId) ?? null);
    return [...new Set([own, guard, ...(extra[i] ?? [])])];
  });
}

/** A row's year and the event its attribution read for that year (null: the year had no mapping). */
export interface RowYearCheck {
  year: number;
  eventId: string | null;
}

/** Each row's year check, in row order; null for a row with no year. */
export function rowYearChecks(attribution: YearAttribution, sourceIds: readonly string[]): (RowYearCheck | null)[] {
  return sourceIds.map((id) => {
    const year = attribution.yearBySource.get(id) ?? null;
    return year === null ? null : { year, eventId: attribution.guardBySource.get(id) ?? null };
  });
}

/**
 * The years whose camp-year event is no longer the one attribution read, sorted. The writer calls it
 * inside the insert transaction, under the year-ownership lock that every camp-year mapping writer
 * takes, so the mapping it reads is the one the insert commits against. A year that was missing and
 * is now mapped counts: its rows would otherwise go in with `event_id` NULL and an id-map entry, and
 * no later run would attribute them.
 */
export async function changedYears(
  checks: readonly (RowYearCheck | null)[],
  resolveYearEvent: ResolveYearEvent,
): Promise<number[]> {
  const current = new Map<number, string | null | undefined>();
  for (const check of checks) {
    if (!check || current.has(check.year)) continue;
    const resolution = await resolveYearEvent(check.year);
    // A blocked year has no event any row could carry, so it matches no attribution.
    const eventId =
      resolution.status === "mapped" ? resolution.event.id : resolution.status === "missing" ? null : undefined;
    current.set(check.year, eventId);
  }
  const changed = new Set<number>();
  for (const check of checks) if (check && current.get(check.year) !== check.eventId) changed.add(check.year);
  return [...changed].sort((a, b) => a - b);
}

/** The reason a year's rows are refused when its event changed while the run was importing them. */
export const YEAR_CHANGED_REASON = "its camp year's event changed during the import; run the import again";

/** One warning per year whose event changed before the write, with the rows it dropped. */
export function changedYearWarnings(
  table: TargetTableName,
  checks: readonly (RowYearCheck | null)[],
  years: readonly number[],
): string[] {
  return years.map((year) => {
    const count = checks.filter((check) => check?.year === year).length;
    return yearRefusalWarning(table, year, count, YEAR_CHANGED_REASON);
  });
}

/** One warning per event the write found archived, with the rows it dropped. */
export function archivedWriteWarnings(
  attribution: YearAttribution,
  guards: readonly (readonly (string | null)[])[],
  archivedEventIds: readonly string[],
): string[] {
  const warnings: string[] = [];
  const archived = new Set(archivedEventIds);
  // A row counts once, under the first of its events found archived.
  const firstArchived = guards.map((ids) => ids.find((id) => id !== null && archived.has(id)) ?? null);
  for (const eventId of archivedEventIds) {
    const event = attribution.events.get(eventId);
    const count = firstArchived.filter((id) => id === eventId).length;
    if (count === 0) continue;
    // A tiered row takes its tier's event (`attributeTierEvents`), not a year's, so no year names it.
    if (event) warnings.push(yearRefusalWarning(attribution.table, event.year, count, archivedReason(event.name)));
    else
      warnings.push(
        `${labelOf(attribution.table)} were not imported (${count} row(s)): their fee tier belongs to an archived event, which is read-only. Correct the tier in the source, then re-run ${attribution.table}.`,
      );
  }
  return warnings;
}

/**
 * Both spellings of the event column a target row can carry. The executor's toDrizzleRow keeps a
 * property-form key (`eventId`) over the DB-name key (`event_id`), so either one decides the inserted
 * event and the importer must own both.
 */
export const EVENT_COLUMNS: readonly string[] = ["event_id", "eventId"];

/** A target row with `event_id` set to `eventId` and the `eventId` alias dropped. */
function withEventColumn(row: TargetRow, eventId: string | null): TargetRow {
  const { eventId: _alias, ...rest } = row;
  return { ...rest, event_id: eventId };
}

/** Set a built target row's `event_id` from the attribution, over anything a mapping wrote. */
export function withYearEvent(row: TargetRow, sourceId: string, attribution: YearAttribution): TargetRow {
  return withEventColumn(row, attribution.eventBySource.get(sourceId) ?? null);
}

/** A row of an {@link ANNUAL_ONLY_TABLES} table: `event_id` NULL, over anything a mapping wrote. */
export function withoutEvent(row: TargetRow): TargetRow {
  return withEventColumn(row, null);
}

/**
 * Refuse a plan that maps `event_id` or its `eventId` alias (any column or FK remap reading or
 * writing either) on a table whose event the importer owns.
 */
export function assertNoEventMapping(mapping: Pick<TableMapping, "targetTable" | "columns" | "fkRemaps">): void {
  if (!ownsEventColumn(mapping.targetTable)) return;
  const isEvent = (column: unknown) => typeof column === "string" && EVENT_COLUMNS.includes(column);
  const touches = mapping.columns.some(
    (c) =>
      ("sourceColumn" in c && isEvent(c.sourceColumn)) ||
      ("targetColumn" in c && isEvent(c.targetColumn)) ||
      ("targetColumns" in c && (c.targetColumns as readonly string[]).some(isEvent)),
  );
  const remaps = mapping.fkRemaps.some((fk) => isEvent(fk.sourceColumn) || isEvent(fk.targetColumn));
  if (touches || remaps)
    throw new Error(`${mapping.targetTable}.event_id is set by the importer from the camp year; remove its mapping`);
}

/** The event of each fee tier found in the org, by tier id; a tier not in the org is absent. */
export type LoadFeeTierEvents = (tierIds: readonly string[]) => Promise<ReadonlyMap<string, string | null>>;

/** Tables whose tiered rows follow their fee tier's event, with the noun a refusal names them by. */
const TIERED_TABLES: Readonly<Partial<Record<TargetTableName, string>>> = {
  dues_payments: "dues line(s)",
  fee_assignments: "fee assignment(s)",
};

export function isTieredTable(table: TargetTableName): boolean {
  return TIERED_TABLES[table] !== undefined;
}

/**
 * A dues line or fee assignment that names a fee tier takes its tier's event, as the finance backfill
 * does (`*_org_event_fee_tier_fkey` pairs them), and a row whose tier is not in the org is refused. A
 * row with no tier keeps the event it was given. The WAFW plan maps no tier, so its rows are
 * unchanged; this guards a plan that does. Rows come back in order, minus the refused ones, each of
 * which gets a warning.
 */
export async function attributeTierEvents(
  table: TargetTableName,
  entries: readonly { sourceUuid: string; row: TargetRow }[],
  loadFeeTierEvents: LoadFeeTierEvents | undefined,
  warnings: string[],
): Promise<{ kept: { sourceUuid: string; row: TargetRow }[] }> {
  const noun = TIERED_TABLES[table];
  if (!noun) return { kept: [...entries] };
  // Read through the writer's row (`canonicalRowFor`), so the tier checked here is the tier inserted:
  // a property-form `feeTierId` wins over `fee_tier_id`, and an uppercase id matches the lookup.
  const lines = entries.map((entry) => ({ ...entry, row: canonicalRowFor(table, entry.row) }));
  const tierIds = [
    ...new Set(lines.map(({ row }) => row.fee_tier_id).filter((id): id is string => typeof id === "string")),
  ];
  if (tierIds.length === 0) return { kept: [...lines] };
  if (!loadFeeTierEvents) throw new Error(`${labelOf(table)} with a fee tier require the fee tier event lookup`);
  const tierEvents = await loadFeeTierEvents(tierIds);
  const kept: { sourceUuid: string; row: TargetRow }[] = [];
  const refusedSourceIds: string[] = [];
  for (const entry of lines) {
    const tierId = entry.row.fee_tier_id;
    if (typeof tierId !== "string") {
      kept.push(entry);
      continue;
    }
    if (!tierEvents.has(tierId)) {
      refusedSourceIds.push(entry.sourceUuid);
      continue;
    }
    kept.push({ ...entry, row: withEventColumn(entry.row, tierEvents.get(tierId) ?? null) });
  }
  if (refusedSourceIds.length > 0)
    warnings.push(`${refusedSourceIds.length} ${noun} were not imported: their fee tier is not in this organization.`);
  return { kept };
}

/**
 * The bike rental statuses `guard_bike_rental_event_window` checks; a row with no status takes the
 * column default, `pending_waiver`, which it also checks.
 */
const WINDOWED_RENTAL_STATUSES: ReadonlySet<string> = new Set([
  "pending_waiver",
  "pending_payment",
  "reserved",
  "checked_out",
]);

/**
 * The event whose operational window (dates and a timezone) a row needs before it can be inserted,
 * or null. An active bike rental assigned a bike must have one: without it the guard raises
 * `bike_rentals_event_window_required`, which would roll back the whole table's insert. Camp-year
 * provisioning mints undated draft events, so the writer checks this first and leaves such rows
 * for a re-run once the event is dated. `row` is in the writer's shape (`canonicalRowFor`).
 */
export function windowEventOf(table: TargetTableName, row: TargetRow): string | null {
  if (table !== "bike_rentals") return null;
  const eventId = typeof row.event_id === "string" && row.event_id !== "" ? row.event_id : null;
  const hasBike = typeof row.bike_id === "string" && row.bike_id !== "";
  const status = row.status == null ? "pending_waiver" : String(row.status);
  return eventId && hasBike && WINDOWED_RENTAL_STATUSES.has(status) ? eventId : null;
}

/** One `unfinished` line per event the writer found without dates, with the rows it left. */
export function undatedEventLines(
  table: TargetTableName,
  windowEvents: readonly (string | null)[],
  undated: readonly string[],
  eventName: (eventId: string) => string,
): string[] {
  return undated.flatMap((eventId) => {
    const count = windowEvents.filter((id) => id === eventId).length;
    if (count === 0) return [];
    const name = eventName(eventId);
    return [
      `${count} ${table} row(s) with an assigned bike were not imported: ${name} has no dates or timezone, which a bike assignment needs. Set dates for ${name}, then re-run ${table}.`,
    ];
  });
}

/**
 * Importer target tables with an "event or legacy year" CHECK (`*_event_or_legacy_year_check`,
 * `*_legacy_year_required`: `event_id IS NOT NULL OR year IS NOT NULL`). NOT VALID or not, it is
 * checked on every insert, so one row with neither would roll back its table's whole insert.
 * dues_payments is not one: 20261102140000 dropped its CHECK, so a dues line with neither is valid.
 * A test keeps this set equal to the schema's CHECKs.
 */
export const EVENT_OR_YEAR_TABLES: ReadonlySet<TargetTableName> = new Set([
  "bike_rentals",
  "discounts_applied",
  "fee_assignments",
  "fee_tiers",
  "givebutter_widgets",
  "sap_allocations",
  "sap_assignments",
  "sap_day_allocations",
  "scholarships",
  "shelter_payer_requests",
  "shelters",
]);

/**
 * Split rows the table's event-or-year CHECK would refuse (no event and no year, read as the writer
 * writes them) from the rest. The refused ones are not submitted; `line` says why, for `unfinished`.
 */
export function withoutEventOrYear<E extends { row: TargetRow }>(
  table: TargetTableName,
  entries: readonly E[],
): { kept: E[]; line: string | null } {
  if (!EVENT_OR_YEAR_TABLES.has(table)) return { kept: [...entries], line: null };
  const kept = entries.filter(({ row }) => {
    const written = canonicalRowFor(table, row);
    return written.event_id != null || written.year != null;
  });
  const refused = entries.length - kept.length;
  if (refused === 0) return { kept, line: null };
  return {
    kept,
    line: `${refused} ${table} row(s) were not imported: they have neither an event nor a year, and ${table} requires one. Give their source rows a year, or their camp year an event, then re-run ${table}.`,
  };
}
