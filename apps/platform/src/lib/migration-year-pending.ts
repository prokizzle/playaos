/**
 * What still has to import before an imported camp year may be finalized (playa-0i3qp.11.5.13).
 *
 * Recomputed on every call from the CURRENT source rows and `migration_id_map`, over the WAFW
 * profile's default plan plus every requirement an import recorded (`migration-requirements.ts`),
 * never only the plan an operator last submitted: a scoped, edited or later-disabled plan must not
 * make a year look complete. Nothing is stored here.
 *
 * pending(Y) = the unmapped source rows whose year resolves to Y, plus every unmapped source row
 * whose year cannot be resolved. A year verifies only when both are zero: finalize fails closed
 * rather than ignore rows it cannot place.
 *
 * - A source row the import writes and that has no id-map entry is unmapped. That includes a row an
 *   FK `skip_row` keeps skipping: the operator fixes the source or the mapping. The rows a row
 *   transform deliberately leaves behind are not ({@link PENDING_EXCLUSIONS}).
 * - A row's candidate years are the years the import would write for it, read from the runner's own
 *   row builders (`builtMainYear`, `builtFanoutYear`) and never from a parallel rule here. A row the
 *   runner writes no year for takes its `table_id` parents' candidate years: a shift signup has no
 *   year, so it belongs to its shift's. A mapping that drops `year` writes none, so its rows take
 *   their parents' years, else they are org-wide.
 * - A row two mappings (the default and a recorded variant) place in different years is pending in
 *   each of them: the candidate years are the union over every mapping. A row one mapping places in
 *   no year is org-wide even when another places it in a year: it blocks every year, not only that
 *   one (playa-0i3qp.11.141).
 * - A fan-out row's candidate years are the year `buildFanoutRow` writes (`year_joined`, else
 *   `created_at`) plus its parent row's, so it is pending in both and fails closed.
 * - A year-less table the operator attributes to a camp year (pending payer requests, the base-dues
 *   Givebutter selection) takes the years the import recorded for it (`migration-provenance.ts`),
 *   whatever the plan enables.
 * - A row with no candidate year (an account-global table such as profiles or payments, an email log
 *   with no broadcast, an attributed table with no recorded year) is org-wide: it blocks every year.
 *   A year's rows reference account-global rows, so the year is not complete while they are missing.
 * - A mapping the runner refuses to run (two mappings onto `year`) leaves its rows org-wide.
 * - A table the source does not have (schema discovery) is skipped: it has no rows to import.
 * - A mapped id no longer in the source is listed for information only. It cannot be attributed to
 *   a year (its row is gone), so it is per table and never blocks.
 */

import { fanoutKey } from "./migration-camp-year-steps";
import { boundTableOf, decodeBindings, KEY_TABLE_KEY } from "./migration-key-bindings";
import { memberKeyOf } from "./migration-key-ownership";
import type { FanoutMapping, MappingPlan, TableMapping, TargetTableName } from "./migration-mapping-types";
import { aliasedColumnWrites, unownedColumnWrites, unprovenRemaps } from "./migration-owned-references";
import {
  archivedRows,
  inheritedEventRefs,
  inheritedEventSources,
  inheritedParentNoun,
  resolveInheritedEvents,
} from "./migration-participation";
import { mapKeyOf, needsYearAttribution } from "./migration-provenance";
import { assertResolvableRequirements, distinctRequirements, type Requirement } from "./migration-requirements";
import {
  builtFanoutYear,
  builtMainRow,
  builtMainYear,
  type FinalReason,
  importableSourceRows,
  loadRowLookups,
  type RunnerPorts,
  type SourceRow,
} from "./migration-runner";
import { WAFW_DEFAULT_PLAN } from "./wafw-default-mapping";

/**
 * Why finalize never counts a row the runner codes final, one entry per final code of
 * `NOT_ATTEMPTED_DISPOSITION`: a new final code does not compile until it says how pending skips it.
 * Every retryable code is a row pending counts (22, #2512).
 * - `mapped`: the row is in the id map.
 * - `not_importable`: {@link importableSourceRows} leaves it out, for the runner and pending alike.
 * - `year_not_finalized`: two cases, each final for its own reason.
 *   - Its year is closed (finalized in PlayaOS, or the year's own event archived). PlayaOS allows that
 *     only after finalize verified the year (`unverifiedImportedYearBlocker`), so finalize never
 *     evaluates the year again.
 *   - It is a group C child whose parent's event is archived, in a year that may still be open: an
 *     event no camp year targets can be archived at any time. Pending recomputes that from the
 *     current target state with the runner's own rule (`inheritedEvents`) and reports those rows as
 *     {@link ExcludedTable}, never silently.
 */
export const FINAL_NOT_PENDING = {
  already_imported: "mapped",
  filtered_by_plan: "not_importable",
  source_excluded: "not_importable",
  year_closed: "year_not_finalized",
} as const satisfies Record<FinalReason, "mapped" | "not_importable" | "year_not_finalized">;

/** Source ids listed per table on the console page; the count is always exact. */
export const PENDING_SAMPLE = 20;

/**
 * The source rows a row transform deliberately does not import, so they are never pending
 * (`importableSourceRows`). Each is reported to the operator as a run warning instead.
 */
export const PENDING_EXCLUSIONS = [
  {
    sourceTable: "givebutter_active_tier",
    rows: "provider selections other than base_dues",
    reason: "only base dues has a target provider mapping; the others are configured in PlayaOS after cutover",
  },
  {
    sourceTable: "profiles",
    targetTable: "profile_calendar_feed_tokens",
    rows: "profiles without a calendar feed token, with a token that is not a uuid, or sharing another profile's token",
    reason: "the token row needs one unique uuid token; those feeds must be re-issued",
  },
  {
    sourceTable: "refund_events",
    rows: "later rows for an already-seen Givebutter refund id",
    reason: "the target is unique on the refund id; the first row is imported",
  },
] as const;

/**
 * Unmapped source rows of the year that are final, so they do not count: a group C child whose
 * parent is imported and whose parent's event is archived now. Listed so finalize names them.
 */
export interface ExcludedTable {
  sourceTable: string;
  targetTable: TargetTableName;
  /** What the rows' event comes from, as warnings name it (`inheritedParentNoun`), e.g. "shift". */
  parent: string;
  reason: "parent_event_archived";
  count: number;
  /** Up to {@link PENDING_SAMPLE} source ids, ascending. */
  sampleIds: string[];
}

/** "year": the rows resolve to the year. "org": they resolve to no year, so they block every year. */
export type PendingScope = "year" | "org";

export interface PendingTable {
  sourceTable: string;
  targetTable: TargetTableName;
  /** "main" for the table's own rows, else the fan-out target it writes. */
  via: "main" | TargetTableName;
  scope: PendingScope;
  count: number;
  /** Up to {@link PENDING_SAMPLE} source ids, ascending. */
  sampleIds: string[];
  /**
   * Set when the rows are pending because the import recorded no camp year for the table, or
   * (`legacy_record`) because only a partial requirement from an earlier version of the importer
   * still counts them: a complete requirement proves them final, but a partial one never lets a row
   * go, so a re-run does not clear them (supersession is playa-0i3qp.11.139).
   */
  reason?: "no_year_attribution" | "unresolvable_year" | "legacy_record";
}

export interface VanishedTable {
  sourceTable: string;
  targetTable: TargetTableName;
  /** Mapped source ids that are no longer in the source. */
  count: number;
}

export interface ImportedYearPending {
  year: number;
  pending: PendingTable[];
  /** Rows that resolve to this year. */
  yearCount: number;
  /** Rows that resolve to no year: they block every year. */
  orgCount: number;
  /** `yearCount + orgCount`. Zero means the year may be finalized. */
  total: number;
  /** The rows of `total` held only by a partial legacy requirement (`legacy_record`); absent when none. */
  legacyHeld?: number;
  vanished: VanishedTable[];
  /** Rows of this year left out as final: not in `total`. */
  excluded: ExcludedTable[];
}

type Ports = Pick<RunnerPorts, "readSource" | "loadLookup" | "loadParentEvents" | "loadArchivedEvents">;

/** What the import recorded and the source has, read once per request. */
export interface PendingContext {
  /** The tables the source exposes (schema discovery); any other default-plan table is skipped. */
  sourceTables: ReadonlySet<string>;
  /** The camp years each attributed table was imported under, by id-map key. */
  attributions: ReadonlyMap<string, ReadonlySet<number>>;
  /** Every table and fan-out an import recorded using, enabled now or not. */
  requirements: readonly Requirement[];
}

/** Recompute `year`'s pending rows. `plan` exists for tests; callers use the default. */
export async function importedYearPending(
  year: number,
  ports: Ports,
  context: PendingContext,
  plan: MappingPlan = WAFW_DEFAULT_PLAN,
): Promise<ImportedYearPending> {
  const sources = new Map<string, Promise<SourceRow[]>>();
  const read = (table: string) => {
    let rows = sources.get(table);
    if (!rows) {
      rows = ports.readSource(table);
      sources.set(table, rows);
    }
    return rows;
  };

  // This plan's member key completes only this plan's mappings; a recorded requirement is read
  // with what it recorded (Copilot r4559883575).
  const enabled = distinctRequirements(
    plan.tables.filter((t) => t.enabled),
    memberKeyOf(plan),
    context.requirements,
    plan,
  ).filter((t) => context.sourceTables.has(t.sourceTable));
  const candidatesOf = candidateYearsResolver(enabled, read);
  // One entry per pending source identity: two mappings of one key (the default and a recorded
  // variant) resolve the same row, and it must count once. A row counts in the year when any of
  // them places it there, else org-wide when any places it in no year, else not at all (every one
  // places it in another year).
  const identities = new Map<string, Identity>();
  const finals = new Map<string, Identity>();
  const vanished = new Map<string, VanishedTable>();
  for (const mapping of enabled) {
    const rows = importableSourceRows(mapping, await read(mapping.sourceTable));
    const attributed = needsYearAttribution(mapping);
    const runnable = attributed || runnerAccepts(mapping, plan);
    const candidates = runnable && !attributed ? await candidatesOf(mapping) : null;
    const ruleOf = (yearsOf: RowYear | null): YearRule => {
      if (attributed) return attributedRule(context.attributions.get(mapKeyOf(mapping)), year);
      return yearsOf ? plainRule(yearsOf, year) : UNRESOLVABLE_RULE;
    };
    const mapped = await ports.loadLookup(mapKeyOf(mapping));
    const unmapped = rows.filter((row) => !mapped.has(String(row.id)));
    const closed = await underArchivedParent(mapping, unmapped, ports);
    const rule = ruleOf(candidates?.main ?? null);
    note(
      identities,
      mapping,
      "main",
      mapKeyOf(mapping),
      unmapped.filter((row) => !closed.has(row)),
      rule,
    );
    note(finals, mapping, "main", mapKeyOf(mapping), [...closed], rule);
    const gone = goneCount(rows, mapped);
    if (gone && !vanished.has(mapKeyOf(mapping)))
      vanished.set(mapKeyOf(mapping), {
        sourceTable: mapping.sourceTable,
        targetTable: mapping.targetTable,
        count: gone,
      });
    for (const fanout of mapping.fanouts ?? []) {
      const fanoutMapped = await ports.loadLookup(fanoutKey(fanout));
      const unmapped = rows.filter((row) => row[fanout.sourceColumn] != null && !fanoutMapped.has(String(row.id)));
      note(
        identities,
        mapping,
        fanout.targetTable,
        fanoutKey(fanout),
        unmapped,
        ruleOf(candidates?.fanout(fanout) ?? null),
      );
    }
  }
  // A row a complete requirement proves final and only a partial one still counts is held by the
  // legacy record: fail closed, but named apart, since a re-run does not clear it (playa-0i3qp.11.139).
  for (const [key, identity] of identities)
    if (!identity.countedByComplete && finals.has(key)) identity.reason = "legacy_record";
  const pending = pendingTables(identities);
  const legacyHeld = pending.filter((t) => t.reason === "legacy_record").reduce((n, t) => n + t.count, 0);
  // A row another mapping of its key still counts is pending, not final (fail closed).
  const excluded = excludedTables([...finals].filter(([key]) => !identities.has(key)).map(([, identity]) => identity));
  const count = (scope: PendingScope) => pending.filter((t) => t.scope === scope).reduce((n, t) => n + t.count, 0);
  const yearCount = count("year");
  const orgCount = count("org");
  return {
    year,
    pending,
    yearCount,
    orgCount,
    total: yearCount + orgCount,
    ...(legacyHeld > 0 ? { legacyHeld } : {}),
    vanished: [...vanished.values()],
    excluded,
  };
}

/**
 * The rows of a group C mapping under an archived event, read from the current target state. Each
 * row is built by the runner's own builder and lookups ({@link builtMainRow}, {@link loadRowLookups}),
 * and its parent references read as the runner reads them ({@link inheritedEventRefs}), then checked
 * by the runner's rule ({@link resolveInheritedEvents}, {@link archivedRows}). So pending and the
 * runner never resolve a reference differently, whatever the remap. A row the runner would drop
 * before its event check (an unresolved `skip_row` or `fail` FK) is not final here either.
 * In-run state is the one thing pending cannot see; the runner's verdict on it converges on re-run.
 */
async function underArchivedParent(
  mapping: Requirement,
  rows: readonly SourceRow[],
  ports: Ports,
): Promise<Set<SourceRow>> {
  if (rows.length === 0 || inheritedEventSources(mapping.targetTable).length === 0) return new Set();
  // A record without REQUIREMENT_FORMAT cannot rebuild the run's row: it proves nothing final (fail closed).
  if (mapping.partial) return new Set();
  // Nor can one that writes a parent reference the runner refuses (#2512): a raw copy or constant onto
  // it names a parent the import never vouched for, and no run of it wrote the row. Held pending.
  if (unownedColumnWrites(mapping).length > 0) return new Set();
  // Nor can one whose remap onto such a reference carries no evidence that its key imports that parent
  // (Copilot r4562590050): a key that resolves another table's ids, or any key with entries, would
  // name a parent the run never vouched for. Nor one naming a column by an alias the runner refuses.
  if (unprovenRemaps(mapping).length > 0 || aliasedColumnWrites(mapping).length > 0) return new Set();
  // Nor one whose recorded owner, or member key, its key's binding does not confirm (#2512): an earlier
  // run may have filled the key with another table's ids, so what its own run proved is not enough.
  if (await unboundRemaps(mapping, ports)) return new Set();
  if (!ports.loadParentEvents || !ports.loadArchivedEvents)
    throw new Error(`Finalize of ${mapping.targetTable} requires the parent event lookups`);
  const lookups = await loadRowLookups(mapping.memberMapKey, mapping, ports);
  const built = rows.flatMap((row) => {
    const target = builtMainRow(mapping, row, lookups);
    return target ? [{ row, target }] : [];
  });
  const refs = built.map(({ target }) => inheritedEventRefs(mapping.targetTable, target));
  const resolved = await resolveInheritedEvents(mapping.targetTable, refs, ports.loadParentEvents);
  const archived = await archivedRows(resolved, ports.loadArchivedEvents);
  return new Set(built.filter((_entry, i) => archived[i]).map(({ row }) => row));
}

/** Whether a `table_id` remap's recorded owner differs from the table its key is bound to. */
async function unboundRemaps(mapping: Requirement, ports: Ports): Promise<boolean> {
  const owned = mapping.fkRemaps.filter((fk) => fk.resolveVia === "table_id" && fk.owns !== undefined);
  const member = mapping.memberMapKey;
  if (owned.length === 0 && member === undefined) return false;
  const bindings = decodeBindings(await ports.loadLookup(KEY_TABLE_KEY));
  // The member key its run read must still name profiles (#2512): an unbound key a later run bound to
  // another table holds that table's ids, which would resolve as members.
  if (member !== undefined && boundTableOf(member, bindings) !== "profiles") return true;
  return owned.some((fk) => fk.mapKey === undefined || boundTableOf(fk.mapKey, bindings) !== fk.owns);
}

/** A row's candidate years: every year the import would write for it; empty when it writes none. */
export type RowYear = (row: SourceRow) => ReadonlySet<number>;

/** Where a row counts under one mapping: this year, every year ("org"), or another year. */
type Outcome = PendingScope | "other";

interface YearRule {
  scopeOf: (row: SourceRow) => Outcome;
  reason?: PendingTable["reason"];
}

/**
 * A row in the year when any of its candidate years is the year, org-wide when it has none. Fails
 * closed: a row two mappings place in different years is pending in each of them.
 */
const plainRule = (yearOf: RowYear, year: number): YearRule => ({
  scopeOf: (row) => {
    const years = yearOf(row);
    if (years.size === 0) return "org";
    return years.has(year) ? "year" : "other";
  },
});

/** A mapping the runner refuses (two mappings onto `year`): its rows block every year. */
const UNRESOLVABLE_RULE: YearRule = { scopeOf: () => "org", reason: "unresolvable_year" };

/** An attributed table: in the year when it was imported under it; with no record, org-wide. */
function attributedRule(years: ReadonlySet<number> | undefined, year: number): YearRule {
  if (!years || years.size === 0) return { scopeOf: () => "org", reason: "no_year_attribution" };
  const scope: Outcome = years.has(year) ? "year" : "other";
  return { scopeOf: () => scope };
}

/** Whether the runner would run `mapping` at all: it refuses a plan with two mappings onto `year`. */
function runnerAccepts(mapping: TableMapping, plan: MappingPlan): boolean {
  try {
    assertResolvableRequirements({ ...plan, tables: [{ ...mapping, enabled: true }] });
    return true;
  } catch {
    return false;
  }
}

/** A mapping's candidate years for its own rows and for each of its fan-outs. */
export interface CandidateYears {
  main: RowYear;
  fanout: (fanout: FanoutMapping) => RowYear;
}

/**
 * The candidate years of each mapping's rows, asked of the runner's own row builders: the year
 * `builtMainYear` stores, else the union of the row's `table_id` parents' candidate years (over every
 * mapping of the parent's key, default and recorded). A fan-out's are the year `builtFanoutYear`
 * stores plus its parent row's. Parent years are read once per id-map key; a cycle of remaps
 * resolves to no parent year rather than recursing.
 */
export function candidateYearsResolver(
  enabled: readonly TableMapping[],
  read: (table: string) => Promise<SourceRow[]>,
): (mapping: TableMapping) => Promise<CandidateYears> {
  const parentYears = new Map<string, Promise<Map<string, ReadonlySet<number>>>>();
  const byKey = (mapKey: string) => enabled.filter((t) => mapKeyOf(t) === mapKey);

  const mainOf = async (mapping: TableMapping, visiting: ReadonlySet<string>): Promise<RowYear> => {
    const parents: { column: string; years: Map<string, ReadonlySet<number>> }[] = [];
    for (const remap of mapping.fkRemaps) {
      if (remap.resolveVia !== "table_id" || !remap.mapKey || visiting.has(remap.mapKey)) continue;
      const variants = byKey(remap.mapKey);
      if (variants.length === 0) continue;
      parents.push({ column: remap.sourceColumn, years: await yearsOf(variants, remap.mapKey, visiting) });
    }
    // An attributed parent stores no year of its own (its camp year is recorded, not written).
    const attributed = needsYearAttribution(mapping);
    return (row) => {
      const own = attributed ? null : builtMainYear(mapping, row);
      if (own !== null) return new Set([own]);
      const years = new Set<number>();
      for (const { column, years: byParent } of parents) {
        const parentId = row[column];
        for (const parentYear of parentId == null ? [] : (byParent.get(String(parentId)) ?? [])) years.add(parentYear);
      }
      return years;
    };
  };

  const yearsOf = (variants: readonly TableMapping[], mapKey: string, visiting: ReadonlySet<string>) => {
    let years = parentYears.get(mapKey);
    if (!years) {
      years = (async () => {
        const out = new Map<string, Set<number>>();
        for (const variant of variants) {
          const yearOf = await mainOf(variant, new Set([...visiting, mapKey]));
          for (const row of importableSourceRows(variant, await read(variant.sourceTable))) {
            const id = String(row.id);
            out.set(id, new Set([...(out.get(id) ?? []), ...yearOf(row)]));
          }
        }
        return out;
      })();
      parentYears.set(mapKey, years);
    }
    return years;
  };

  return async (mapping) => {
    const main = await mainOf(mapping, new Set([mapKeyOf(mapping)]));
    return {
      main,
      fanout: (fanout) => (row) => {
        const own = builtFanoutYear(fanout, row);
        return new Set([...(own === null ? [] : [own]), ...main(row)]);
      },
    };
  };
}

/** An unmapped source row, by id-map key, target and source id, with every mapping's outcome. */
interface Identity {
  mapping: TableMapping;
  via: PendingTable["via"];
  id: string;
  outcomes: Set<Outcome>;
  reason?: PendingTable["reason"];
  /** A complete (non-partial) requirement counts the row as pending too. */
  countedByComplete?: true;
}

function note(
  identities: Map<string, Identity>,
  mapping: TableMapping,
  via: PendingTable["via"],
  mapKey: string,
  unmapped: readonly SourceRow[],
  rule: YearRule,
): void {
  for (const row of unmapped) {
    const id = String(row.id);
    const key = JSON.stringify([mapKey, via, id]);
    const identity = identities.get(key) ?? { mapping, via, id, outcomes: new Set<Outcome>() };
    identity.outcomes.add(rule.scopeOf(row));
    if (rule.reason) identity.reason = rule.reason;
    if (!("partial" in mapping && mapping.partial)) identity.countedByComplete = true;
    identities.set(key, identity);
  }
}

/**
 * The identity's scope: the year when any mapping places it there, org-wide when any places it in no
 * year, and none only when every mapping that counts it places it in another year. A mapping that
 * resolves no year for a row blocks every year, whatever another mapping says (playa-0i3qp.11.141):
 * adding a mapping's outcome can add a block, never remove one.
 */
function scopeOfIdentity(identity: Identity): PendingScope | null {
  if (identity.outcomes.has("year")) return "year";
  if (identity.outcomes.has("org")) return "org";
  return null;
}

/** The reason a pending table names: a legacy hold in any scope, a missing year only org-wide. */
function reasonOf(identity: Identity, scope: PendingScope): PendingTable["reason"] {
  return identity.reason === "legacy_record" || scope === "org" ? identity.reason : undefined;
}

/** The counting identities, as one table per source table, target, via, scope and reason. */
function pendingTables(identities: ReadonlyMap<string, Identity>): PendingTable[] {
  const groups = new Map<string, { identity: Identity; scope: PendingScope; ids: string[] }>();
  for (const identity of identities.values()) {
    const scope = scopeOfIdentity(identity);
    if (!scope) continue;
    const reason = reasonOf(identity, scope);
    const key = JSON.stringify([
      identity.mapping.sourceTable,
      identity.mapping.targetTable,
      identity.via,
      scope,
      reason,
    ]);
    const group = groups.get(key) ?? { identity, scope, ids: [] };
    group.ids.push(identity.id);
    groups.set(key, group);
  }
  return [...groups.values()].map(({ identity, scope, ids }) =>
    pendingTable(identity.mapping, identity.via, scope, ids, reasonOf(identity, scope)),
  );
}

/** The final identities that land in the year (or org-wide), as one table per source and target. */
function excludedTables(identities: readonly Identity[]): ExcludedTable[] {
  const groups = new Map<string, { identity: Identity; ids: string[] }>();
  for (const identity of identities) {
    if (!scopeOfIdentity(identity)) continue;
    const key = JSON.stringify([identity.mapping.sourceTable, identity.mapping.targetTable]);
    const group = groups.get(key) ?? { identity, ids: [] };
    group.ids.push(identity.id);
    groups.set(key, group);
  }
  return [...groups.values()].map(({ identity, ids }) => {
    const sorted = [...ids].sort();
    return {
      sourceTable: identity.mapping.sourceTable,
      targetTable: identity.mapping.targetTable,
      parent: inheritedParentNoun(identity.mapping.targetTable),
      reason: "parent_event_archived",
      count: sorted.length,
      sampleIds: sorted.slice(0, PENDING_SAMPLE),
    };
  });
}

function goneCount(rows: readonly SourceRow[], mapped: ReadonlyMap<string, string>): number {
  const present = new Set(rows.map((row) => String(row.id)));
  return [...mapped.keys()].filter((id) => !present.has(id)).length;
}

function pendingTable(
  mapping: TableMapping,
  via: PendingTable["via"],
  scope: PendingScope,
  ids: string[],
  reason?: PendingTable["reason"],
): PendingTable {
  const sorted = [...ids].sort();
  return {
    sourceTable: mapping.sourceTable,
    targetTable: mapping.targetTable,
    via,
    scope,
    count: sorted.length,
    sampleIds: sorted.slice(0, PENDING_SAMPLE),
    ...(reason ? { reason } : {}),
  };
}
