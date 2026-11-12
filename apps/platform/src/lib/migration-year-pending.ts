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
 *   each of them: the candidate years are the union over every mapping.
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
import type { FanoutMapping, MappingPlan, TableMapping, TargetTableName } from "./migration-mapping-types";
import { mapKeyOf, needsYearAttribution } from "./migration-provenance";
import { assertResolvableRequirements, distinctRequirements } from "./migration-requirements";
import {
  builtFanoutYear,
  builtMainYear,
  importableSourceRows,
  type RunnerPorts,
  type SourceRow,
} from "./migration-runner";
import { WAFW_DEFAULT_PLAN } from "./wafw-default-mapping";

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
  /** Set when the rows are pending because the import recorded no camp year for the table. */
  reason?: "no_year_attribution" | "unresolvable_year";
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
  vanished: VanishedTable[];
}

type Ports = Pick<RunnerPorts, "readSource" | "loadLookup">;

/** What the import recorded and the source has, read once per request. */
export interface PendingContext {
  /** The tables the source exposes (schema discovery); any other default-plan table is skipped. */
  sourceTables: ReadonlySet<string>;
  /** The camp years each attributed table was imported under, by id-map key. */
  attributions: ReadonlyMap<string, ReadonlySet<number>>;
  /** Every table and fan-out an import recorded using, enabled now or not. */
  requirements: readonly TableMapping[];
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

  const enabled = distinctRequirements([...plan.tables.filter((t) => t.enabled), ...context.requirements]).filter((t) =>
    context.sourceTables.has(t.sourceTable),
  );
  const candidatesOf = candidateYearsResolver(enabled, read);
  // One entry per pending source identity: two mappings of one key (the default and a recorded
  // variant) resolve the same row, and it must count once. A row counts in the year when any of
  // them places it there, not at all when one places it in another year, else org-wide.
  const identities = new Map<string, Identity>();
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
    note(
      identities,
      mapping,
      "main",
      mapKeyOf(mapping),
      rows.filter((row) => !mapped.has(String(row.id))),
      ruleOf(candidates?.main ?? null),
    );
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
  const pending = pendingTables(identities);
  const count = (scope: PendingScope) => pending.filter((t) => t.scope === scope).reduce((n, t) => n + t.count, 0);
  const yearCount = count("year");
  const orgCount = count("org");
  return { year, pending, yearCount, orgCount, total: yearCount + orgCount, vanished: [...vanished.values()] };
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
    identities.set(key, identity);
  }
}

/** The identity's scope: the year when any mapping places it there; none when one places it elsewhere. */
function scopeOfIdentity(identity: Identity): PendingScope | null {
  if (identity.outcomes.has("year")) return "year";
  if (identity.outcomes.has("other")) return null;
  return "org";
}

/** The counting identities, as one table per source table, target, via, scope and reason. */
function pendingTables(identities: ReadonlyMap<string, Identity>): PendingTable[] {
  const groups = new Map<string, { identity: Identity; scope: PendingScope; ids: string[] }>();
  for (const identity of identities.values()) {
    const scope = scopeOfIdentity(identity);
    if (!scope) continue;
    const reason = scope === "org" ? identity.reason : undefined;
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
    pendingTable(identity.mapping, identity.via, scope, ids, scope === "org" ? identity.reason : undefined),
  );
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
