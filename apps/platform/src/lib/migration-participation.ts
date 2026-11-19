/**
 * The member side of an imported row's event (playa-0i3qp.11.5.13, PR 2). A member-keyed row with an
 * event names a participation of that member in that event, and most of these tables enforce it
 * with an `(org_id, event_id, <member>)` foreign key to `event_participations`. Validated or NOT VALID,
 * the key is checked on every insert, so one such row would fail its whole chunk. The importer checks
 * participations first and decides per row:
 *
 * - group B, own year: the row took its year's event (`attributeYearEvents`). Where the event must
 *   have the participation the row is refused. Financial records whose loss no later run can repair
 *   (fee assignments, scholarships) are imported annual instead, with their year and tier kept. A
 *   table with no such key keeps the event, with a warning.
 * - group C, child: a BEFORE INSERT trigger copies the event from the parent, so the importer writes
 *   `event_id` NULL and refuses only the rows whose parent's event lacks the member's participation.
 *
 * Refusals and fallbacks are aggregated into one warning per table and event. The importer never
 * creates a participation to make a row fit.
 */

import type { TargetTableName } from "./migration-mapping-types";
import type { TargetRow } from "./migration-runner";
import { canonicalRowFor } from "./migration-target-schema";

/** What happens to a row whose member has no participation in the row's event. */
export type MissingParticipation = "refuse" | "annual" | "keep";

interface MemberRule {
  /** Member columns (target profile ids) the event's participation must cover. */
  memberColumns: readonly string[];
  missing: MissingParticipation;
}

/** Group B: own-year tables keyed by a member. */
export const YEAR_EVENT_MEMBER_RULES: Readonly<Partial<Record<TargetTableName, MemberRule>>> = {
  bike_rentals: { memberColumns: ["member_id"], missing: "refuse" },
  sap_assignments: { memberColumns: ["user_id"], missing: "refuse" },
  shelters: { memberColumns: ["owner_user_id"], missing: "refuse" },
  // NOT VALID participation keys, still checked on insert; money history is kept annual.
  fee_assignments: { memberColumns: ["user_id"], missing: "annual" },
  scholarships: { memberColumns: ["user_id"], missing: "annual" },
  // No participation key: the row keeps its event.
  shelter_payer_requests: { memberColumns: ["requester_id", "payer_id"], missing: "keep" },
};

/** Parent tables a group C trigger reads the event from. */
export type ParentTable = "shifts" | "meetings" | "shelters" | "documents";

interface InheritRule {
  parentTable: ParentTable;
  parentColumn: string;
  /** Set when the child also has a participation key: its member must take part in the parent's event. */
  memberColumn?: string;
}

/** Group C: children whose `event_id` a BEFORE INSERT trigger copies from the parent. */
export const INHERITED_EVENT_TABLES: Readonly<Partial<Record<TargetTableName, InheritRule>>> = {
  shift_signups: { parentTable: "shifts", parentColumn: "shift_id", memberColumn: "user_id" },
  meeting_rsvps: { parentTable: "meetings", parentColumn: "meeting_id", memberColumn: "user_id" },
  shelter_assignments: { parentTable: "shelters", parentColumn: "shelter_id", memberColumn: "user_id" },
  meeting_date_options: { parentTable: "meetings", parentColumn: "meeting_id" },
  // Its trigger reads the document's event, else the application's; no participation key.
  document_signatures: { parentTable: "documents", parentColumn: "document_id" },
};

/** Tables a group C row's event can come from: its parent, or a signature's owner. */
export type EventSourceTable = ParentTable | "applications" | "event_participations";

/** A column of a group C row naming a row whose event decides it, and that row's table. */
export interface EventSource {
  column: string;
  table: EventSourceTable;
}

/**
 * Where `sync_document_signature_event_id` reads a signature's event, in its order: the document's,
 * else the application's, else the participation's.
 */
const SIGNATURE_EVENT_SOURCES: readonly EventSource[] = [
  { column: "document_id", table: "documents" },
  { column: "application_id", table: "applications" },
  { column: "participation_id", table: "event_participations" },
];

/** The sources of a group C table's event, in its trigger's order; empty for any other table. */
export function inheritedEventSources(table: TargetTableName): readonly EventSource[] {
  const rule = INHERITED_EVENT_TABLES[table];
  if (!rule) return [];
  if (table === "document_signatures") return SIGNATURE_EVENT_SOURCES;
  return [{ column: rule.parentColumn, table: rule.parentTable }];
}

/** What a group C table's warnings and finalize call the rows its event comes from. */
export function inheritedParentNoun(table: TargetTableName): string {
  if (table === "document_signatures") return "document, application or participation";
  return INHERITED_EVENT_TABLES[table]?.parentTable.replace(/s$/, "") ?? "parent";
}

/** A group C row's event as its trigger copies it, and every event the row is checked against. */
export interface InheritedEvents {
  event: string | null;
  checked: string[];
}

/**
 * A group C row's events, from the events of its sources in {@link inheritedEventSources} order (null:
 * no reference, or the referenced row has none). The trigger copies the first present one. Every
 * present one is checked: a signature whose document and owner name different events cannot be
 * written, and one under an archived event never can be, so the row is final (`year_closed`). The
 * runner's prepare, the writer under lock and finalize's pending count all decide on this (22, #2512).
 */
export function inheritedEvents(sourceEvents: readonly (string | null)[]): InheritedEvents {
  const present = sourceEvents.filter(isString);
  return { event: present[0] ?? null, checked: [...new Set(present)] };
}

/**
 * Each row's {@link inheritedEvents}, its sources' events read through `loadParents`. `refs[i][k]` is
 * row i's id for source k (null: none, or not resolved). `preloaded` is the first source's events,
 * already read ({@link effectiveEvents}), so they are not read again.
 */
export async function resolveInheritedEvents(
  table: TargetTableName,
  refs: readonly (readonly (string | null)[])[],
  loadParents: LoadParentEvents | undefined,
  preloaded?: ParentEvents,
): Promise<InheritedEvents[]> {
  const sources = inheritedEventSources(table);
  const maps: ParentEvents[] = [];
  for (const [k, source] of sources.entries()) {
    const ids = [...new Set(refs.flatMap((r) => r[k] ?? []))];
    if (k === 0 && preloaded) maps.push(preloaded);
    else if (ids.length === 0) maps.push(new Map());
    else if (!loadParents) throw new Error(`${table} migration requires the parent event lookup`);
    else maps.push(await loadParents(source.table, ids));
  }
  return refs.map((r) =>
    inheritedEvents(
      sources.map((_source, k) => {
        const id = r[k];
        return id ? (maps[k]?.get(id) ?? null) : null;
      }),
    ),
  );
}

/** Whether any event each row is checked against ({@link inheritedEvents}) is archived now. */
export async function archivedRows(
  resolved: readonly InheritedEvents[],
  loadArchived: LoadArchivedEvents,
): Promise<boolean[]> {
  const events = [...new Set(resolved.flatMap((r) => r.checked))];
  if (events.length === 0) return resolved.map(() => false);
  const archived = await loadArchived(events);
  return resolved.map((r) => r.checked.some((id) => archived.has(id)));
}

/** A group C row's reference for each of its event sources, read as the writer writes it. */
function eventSourceRefs(table: TargetTableName, row: TargetRow): (string | null)[] {
  return inheritedEventSources(table).map((source) => stringValue(row[source.column]));
}

/**
 * A built group C row's reference for each of its event sources, after the same canonical form
 * {@link applyInheritedEvent} reads. Finalize reads a source row's references through this and the
 * runner's builder (`builtMainRow`), so the two can never resolve a parent differently.
 */
export function inheritedEventRefs(table: TargetTableName, row: TargetRow): (string | null)[] {
  return eventSourceRefs(table, canonicalRowFor(table, row));
}

export function inheritsEvent(table: TargetTableName): boolean {
  return INHERITED_EVENT_TABLES[table] !== undefined;
}

/**
 * A table whose rows a missing participation refuses or makes annual: a group B table with such a
 * rule, or a group C child with a participation key. Written before this run's participations
 * import, such a row would be lost or lose its event for good, so it waits for them.
 */
export function dependsOnParticipation(table: TargetTableName): boolean {
  const rule = YEAR_EVENT_MEMBER_RULES[table];
  if (rule !== undefined) return rule.missing !== "keep";
  return INHERITED_EVENT_TABLES[table]?.memberColumn !== undefined;
}

/** `${eventId}:${profileId}` for every participation found among the given events and profiles. */
export type LoadParticipations = (
  eventIds: readonly string[],
  profileIds: readonly string[],
) => Promise<ReadonlySet<string>>;

/** The event of each parent row in the org, by id; a parent not in the org is absent. */
export type LoadParentEvents = (
  table: EventSourceTable,
  ids: readonly string[],
) => Promise<ReadonlyMap<string, string | null>>;

/** Of the given events, the archived ones: read-only, so no participation can arrive in them. */
export type LoadArchivedEvents = (eventIds: readonly string[]) => Promise<ReadonlySet<string>>;

export interface Entry {
  sourceUuid: string;
  row: TargetRow;
  /**
   * Events a check cleared from the row that the write must still recheck under lock: the fee tier's
   * event of a row the participation check kept annual. Its archive still withholds the row.
   */
  guards?: readonly string[];
  /**
   * The event the participation check took off the row because its member had no participation in
   * it (`missing: "annual"`). The writer re-reads that participation under its locks and withholds
   * the row if it now exists (`participation_arrived`, 22 F1).
   */
  annualFrom?: string;
}

export const participationKey = (eventId: string, profileId: string) => `${eventId}:${profileId}`;

/**
 * The members whose participation a row of `table` needs, lowercased: one per member column its rule
 * checks (group B), or its participation key's member (group C). Empty for a table no participation
 * rule covers.
 */
export function neededMembers(table: TargetTableName, row: TargetRow): string[] {
  const columns =
    YEAR_EVENT_MEMBER_RULES[table]?.memberColumns ??
    (INHERITED_EVENT_TABLES[table]?.memberColumn ? [INHERITED_EVENT_TABLES[table].memberColumn] : []);
  if (columns.length === 0) return [];
  const canonical = canonicalRowFor(table, row);
  return columns.flatMap((column) => {
    const profileId = stringValue(canonical[column]);
    return profileId ? [profileId.toLowerCase()] : [];
  });
}

/**
 * The participations a row of `table` needs under `eventId`, as participation keys
 * ({@link neededMembers} under the event). Empty for a row with no event.
 */
export function neededParticipations(table: TargetTableName, row: TargetRow, eventId: string | null): string[] {
  if (eventId === null) return [];
  return neededMembers(table, row).map((profileId) => participationKey(eventId.toLowerCase(), profileId));
}

/** A member's camp year, as `memberYearKey` keys a participation still to come with no event yet. */
export const memberYearKey = (profileId: string, year: number) => `${profileId.toLowerCase()}:${year}`;

/**
 * Entries in the shape the writer inserts (`canonicalRowFor`), so each check reads the member, parent
 * and event ids that are written, whichever spelling or case the plan gave them.
 */
function canonicalEntries(table: TargetTableName, entries: readonly Entry[]): Entry[] {
  return entries.map((entry) => ({ ...entry, row: canonicalRowFor(table, entry.row) }));
}

function stringValue(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

async function loadFor(
  pairs: readonly { eventId: string; profileId: string }[],
  load: LoadParticipations | undefined,
  table: TargetTableName,
): Promise<ReadonlySet<string>> {
  if (pairs.length === 0) return new Set();
  if (!load) throw new Error(`${table} migration requires the event participation lookup`);
  return load([...new Set(pairs.map((p) => p.eventId))], [...new Set(pairs.map((p) => p.profileId))]);
}

function missingWarning(table: TargetTableName, count: number, event: string, missing: MissingParticipation): string {
  const head = `${count} ${table} row(s) for members with no participation in ${event}`;
  if (missing === "refuse") return `${head} were not imported: the event requires the member's participation.`;
  if (missing === "annual")
    return `${head} were imported annual: they will not appear in ${event}'s finance views until the member has a participation and the row is re-attributed.`;
  return `${head}.`;
}

/**
 * The line for rows the annual fallback cannot keep: they have no year, and their table's
 * `*_event_or_legacy_year_check` refuses a row with neither event nor year.
 */
function noAnnualYearLine(table: TargetTableName, count: number, event: string): string {
  return `${count} ${table} row(s) were not imported: their member has no participation in ${event}, and with no year they cannot be kept annual. Add the member's participation in ${event} (their camp year row), then re-run ${table}.`;
}

/**
 * Apply a group B table's participation rule to rows that carry an event. `eventName` labels an event
 * in a warning. Rows come back in order, minus the refused ones. A row the rule would make annual but
 * that has no year is not kept either: annual, it would have neither event nor year, which its
 * table's CHECK refuses, rolling back the whole insert. Those rows get one line per event in
 * `noAnnualYear`, for the runner to leave the table incomplete.
 */
export async function applyYearEventParticipation(
  table: TargetTableName,
  entries: readonly Entry[],
  load: LoadParticipations | undefined,
  eventName: (eventId: string) => string,
  warnings: string[],
  noAnnualYear: string[] = [],
): Promise<Entry[]> {
  const rule = YEAR_EVENT_MEMBER_RULES[table];
  if (!rule) return [...entries];
  const rows = canonicalEntries(table, entries);
  const pairs = rows.flatMap(({ row }) => {
    const eventId = stringValue(row.event_id);
    if (!eventId) return [];
    return rule.memberColumns.flatMap((column) => {
      const profileId = stringValue(row[column]);
      return profileId ? [{ eventId, profileId }] : [];
    });
  });
  const found = await loadFor(pairs, load, table);
  const kept: Entry[] = [];
  const counts = new Map<string, number>();
  const withoutYear = new Map<string, number>();
  for (const entry of rows) {
    const eventId = stringValue(entry.row.event_id);
    const lacks =
      eventId !== null &&
      rule.memberColumns.some((column) => {
        const profileId = stringValue(entry.row[column]);
        return profileId !== null && !found.has(participationKey(eventId, profileId));
      });
    if (!lacks || eventId === null) {
      kept.push(entry);
      continue;
    }
    if (rule.missing === "annual" && entry.row.year == null) {
      withoutYear.set(eventId, (withoutYear.get(eventId) ?? 0) + 1);
      continue;
    }
    counts.set(eventId, (counts.get(eventId) ?? 0) + 1);
    if (rule.missing === "refuse") continue;
    // Annual drops the event from the row, not from the write's check: a tier's archived event still
    // withholds it (`rowGuardEvents`).
    kept.push(
      rule.missing === "annual"
        ? {
            ...entry,
            row: { ...entry.row, event_id: null },
            guards: [...(entry.guards ?? []), eventId],
            annualFrom: eventId,
          }
        : entry,
    );
  }
  for (const [eventId, count] of counts) warnings.push(missingWarning(table, count, eventName(eventId), rule.missing));
  for (const [eventId, count] of withoutYear) noAnnualYear.push(noAnnualYearLine(table, count, eventName(eventId)));
  return kept;
}

/** The event of each parent the rows of a group C child name, by parent id. */
export type ParentEvents = ReadonlyMap<string, string | null>;

async function parentEventsOf(
  table: TargetTableName,
  rule: InheritRule,
  rows: readonly Entry[],
  loadParents: LoadParentEvents | undefined,
): Promise<ParentEvents> {
  const parentIds = [...new Set(rows.map(({ row }) => stringValue(row[rule.parentColumn])).filter(isString))];
  if (parentIds.length === 0) return new Map();
  if (!loadParents) throw new Error(`${table} migration requires the parent event lookup`);
  return loadParents(rule.parentTable, parentIds);
}

/**
 * The event each row will be written under, in row order, read as the write reads it: a group C
 * child takes its parent's event (its trigger copies it), any other row its own `event_id`, which a
 * tiered row already took from its tier (`attributeTierEvents`). The participation hold decides on
 * this event. `parentEvents` comes back for {@link applyInheritedEvent}, so the parents are read once.
 */
export async function effectiveEvents(
  table: TargetTableName,
  entries: readonly Entry[],
  loadParents: LoadParentEvents | undefined,
): Promise<{ events: (string | null)[]; parentEvents?: ParentEvents }> {
  const rows = canonicalEntries(table, entries);
  const rule = INHERITED_EVENT_TABLES[table];
  if (!rule) return { events: rows.map(({ row }) => stringValue(row.event_id)) };
  // A child without a participation key needs no hold, so its parents are not read here.
  if (!rule.memberColumn) return { events: rows.map(() => null) };
  const parentEvents = await parentEventsOf(table, rule, rows, loadParents);
  const events = rows.map(({ row }) => {
    const parentId = stringValue(row[rule.parentColumn]);
    return parentId ? (parentEvents.get(parentId) ?? null) : null;
  });
  return { events, parentEvents };
}

/** The warning for group C rows left out because an event they are checked against is archived. */
function archivedWarning(table: TargetTableName, count: number): string {
  return `${count} ${table} row(s) were not imported: the event of their ${inheritedParentNoun(table)} is archived and read-only.`;
}

/**
 * Which rows of a group C child are under an archived event ({@link inheritedEvents}), in row order,
 * before anything else decides them (22, #2512 F7). The participation hold runs after this: a held
 * row would be coded retryable (`held_year`) though no re-run can write it, while finalize calls it
 * final. The closed rows' warning is pushed here. `preloaded` is the parents' events
 * {@link effectiveEvents} read. All false without the archived-event or parent lookup: the writer
 * refuses an archived event under lock.
 */
export async function archivedChildren(
  table: TargetTableName,
  entries: readonly Entry[],
  loadParents: LoadParentEvents | undefined,
  loadArchived: LoadArchivedEvents | undefined,
  warnings: string[],
  preloaded?: ParentEvents,
): Promise<boolean[]> {
  if (!inheritsEvent(table) || !loadArchived || !loadParents || entries.length === 0) return entries.map(() => false);
  const refs = canonicalEntries(table, entries).map(({ row }) => eventSourceRefs(table, row));
  const archived = await archivedRows(await resolveInheritedEvents(table, refs, loadParents, preloaded), loadArchived);
  const closed = archived.filter(Boolean).length;
  if (closed > 0) warnings.push(archivedWarning(table, closed));
  return archived;
}

/**
 * Prepare a group C table's rows: `event_id` NULL so the trigger copies the parent's. A row under an
 * archived event ({@link inheritedEvents}) is final first, whatever its participation: nothing can be
 * written into a read-only event (`year_closed`, as the writer codes it). Then, where the child has a
 * participation key, refuse the rows whose member does not take part in their event. `preloaded` is
 * the parents' events {@link effectiveEvents} already read.
 */
export async function applyInheritedEvent(
  table: TargetTableName,
  entries: readonly Entry[],
  loadParents: LoadParentEvents | undefined,
  load: LoadParticipations | undefined,
  warnings: string[],
  preloaded?: ParentEvents,
  archive?: { load?: LoadArchivedEvents; closed: string[] },
): Promise<Entry[]> {
  const rule = INHERITED_EVENT_TABLES[table];
  if (!rule) return [...entries];
  const cleared = canonicalEntries(table, entries).map(
    (entry): Entry => ({
      ...entry,
      row: { ...entry.row, event_id: null },
    }),
  );
  const { memberColumn } = rule;
  if (cleared.length === 0) return cleared;
  // A child with no participation key and no parent lookup is left to the writer, which refuses an
  // archived event under lock.
  const resolve = memberColumn !== undefined || (archive?.load !== undefined && loadParents !== undefined);
  if (!resolve) return cleared;
  const refs = cleared.map(({ row }) => eventSourceRefs(table, row));
  const resolved = await resolveInheritedEvents(table, refs, loadParents, preloaded);
  const archived = archive?.load ? await archivedRows(resolved, archive.load) : resolved.map(() => false);
  const rows = cleared.map((entry, i) => ({ entry, event: resolved[i]?.event ?? null, archived: archived[i] }));
  const closed = rows.filter((r) => r.archived).map((r) => r.entry);
  const open = rows.filter((r) => !r.archived);
  let refused: Entry[] = [];
  if (memberColumn) {
    const pairs = open.flatMap(({ entry, event }) => {
      const profileId = stringValue(entry.row[memberColumn]);
      return event && profileId ? [{ eventId: event, profileId }] : [];
    });
    const found = await loadFor(pairs, load, table);
    refused = open
      .filter(({ entry, event }) => {
        const profileId = stringValue(entry.row[memberColumn]);
        return event !== null && profileId !== null && !found.has(participationKey(event, profileId));
      })
      .map((r) => r.entry);
  }
  const parent = inheritedParentNoun(table);
  if (refused.length > 0)
    warnings.push(
      `${refused.length} ${table} row(s) were not imported: their member has no participation in the event of their ${parent}.`,
    );
  if (closed.length > 0) {
    archive?.closed.push(...closed.map((entry) => entry.sourceUuid));
    warnings.push(archivedWarning(table, closed.length));
  }
  const dropped = new Set([...closed, ...refused]);
  return cleared.filter((entry) => !dropped.has(entry));
}

function isString(value: string | null): value is string {
  return value !== null;
}
