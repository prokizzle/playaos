// @vitest-environment node
/**
 * Finalize waits on the year the import writes (playa-0i3qp.11.5.13, Copilot round nine). For every
 * mapping kind the plan grammar accepts, the runner writes a fixture through fake ports, and each
 * written row's year must be one of the candidate years the pending check computed before the write;
 * once written, nothing is pending. A new kind without a fixture fails the typecheck (`FIXTURES` is
 * keyed by the whole kind union).
 */
import { describe, expect, it } from "vitest";

import { fanoutKey } from "./migration-camp-year-steps";
import type { IdMapWrite } from "./migration-id-map-write";
import type { ColumnMapping, FanoutMapping, MappingPlan, TableMapping } from "./migration-mapping-types";
import { remapOwnedPlan, withIdentityParents } from "./migration-owned-fixtures.test-helpers";
import { mapKeyOf } from "./migration-provenance";
import { mappingOfRequirement, requirementOf } from "./migration-requirements";
import {
  builtFanoutYear,
  builtMainYear,
  type RunnerPorts,
  runMigration as runUnwrapped,
  type SourceRow,
  type TargetRow,
} from "./migration-runner";
import { EVENT_OR_YEAR_TABLES, isYearEventTable } from "./migration-year-event";
import { candidateYearsResolver, importedYearPending } from "./migration-year-pending";

/** {@link runUnwrapped} with the plan's owned copies remapped and identity parents (#2512). */
const runMigration: typeof runUnwrapped = (p, orgId, ports, options) => {
  const remapped = remapOwnedPlan(p);
  return runUnwrapped(remapped, orgId, withIdentityParents(remapped, ports), options);
};

type Kind = ColumnMapping["kind"] | "fanout" | "table_id";

/**
 * Year mappings a camp year's event cannot be attributed through (`mappedYearOf`). On a table whose
 * rows take their year's event, such as fee_assignments (playa-0i3qp.11.5.13 group B), the importer
 * refuses the table, so no row waits on a year it might not write.
 */
const UNATTRIBUTABLE_YEAR_KINDS: ReadonlySet<string> = new Set<Kind>(["split", "value_map"]);

interface Fixture {
  label: string;
  /** Run after the members table, in order. */
  tables: TableMapping[];
  sources: Record<string, SourceRow[]>;
}

const MEMBER = { id: "m1", auth_user_id: "u1", email: "a@x.co", year_joined: 2023, fee_tier_id: "t1" };

const FEE_FANOUT: FanoutMapping = {
  sourceColumn: "fee_tier_id",
  targetTable: "fee_assignments",
  whenNull: "skip",
  parentUserIdColumn: "user_id",
  yearColumn: "year",
  yearFrom: "year_joined_or_created_at",
  columns: [
    { kind: "org_id", targetColumn: "org_id" },
    { kind: "copy", sourceColumn: "fee_tier_id", targetColumn: "fee_tier_id" },
  ],
};

const members = (fanouts: FanoutMapping[] = []): TableMapping => ({
  sourceTable: "members",
  targetTable: "profiles",
  enabled: true,
  idStrategy: { kind: "source_column", column: "auth_user_id" },
  columns: [
    { kind: "org_id", targetColumn: "org_id" },
    { kind: "copy", sourceColumn: "email", targetColumn: "email" },
  ],
  fkRemaps: [],
  fanouts,
});

const MEMBER_FK = {
  sourceColumn: "member_id",
  targetColumn: "user_id",
  resolveVia: "member_id_to_profile_id" as const,
  onUnresolved: "fail" as const,
};

/** A fee assignment (a year-bearing target the importer writes without an event) with `columns`. */
const fees = (columns: ColumnMapping[]): TableMapping => ({
  sourceTable: "fee_assignments",
  targetTable: "fee_assignments",
  enabled: true,
  idStrategy: { kind: "auto" },
  columns: [{ kind: "org_id", targetColumn: "org_id" }, ...columns],
  fkRemaps: [MEMBER_FK],
});

const FEE_ROW: SourceRow = {
  id: "fa1",
  member_id: "m1",
  year: 2024,
  season: "2025",
  label: "y2026",
  memo: "2027 later",
};

const feeFixture = (label: string, columns: ColumnMapping[]): Fixture => ({
  label,
  tables: [fees(columns)],
  sources: { fee_assignments: [FEE_ROW] },
});

const FIXTURES: Record<Kind, Fixture[]> = {
  rename: [feeFixture("a rename onto year", [{ kind: "rename", sourceColumn: "season", targetColumn: "year" }])],
  copy: [feeFixture("a copy onto year", [{ kind: "copy", sourceColumn: "season", targetColumn: "year" }])],
  split: [
    feeFixture("a split writing year", [
      { kind: "split", sourceColumn: "memo", transform: "split_name_on_first_space", targetColumns: ["year", "note"] },
    ]),
    feeFixture("a split writing year, with the source year dropped", [
      { kind: "split", sourceColumn: "memo", transform: "split_name_on_first_space", targetColumns: ["year", "note"] },
      { kind: "drop", sourceColumn: "year" },
    ]),
  ],
  constant: [feeFixture("a constant year", [{ kind: "constant", targetColumn: "year", value: "2028" }])],
  generated: [
    feeFixture("a generated column (the source year auto-copies)", [
      { kind: "generated", targetColumn: "note", generator: "new_uuid" },
    ]),
  ],
  org_id: [feeFixture("no mapping onto year (the source year auto-copies)", [])],
  value_map: [
    feeFixture("a value map", [
      { kind: "value_map", sourceColumn: "label", targetColumn: "year", map: { y2026: "2026" } },
    ]),
    feeFixture("a value map's fallback", [
      { kind: "value_map", sourceColumn: "season", targetColumn: "year", map: {}, fallback: "2023" },
    ]),
    feeFixture("a value map passing an unmapped value through", [
      { kind: "value_map", sourceColumn: "season", targetColumn: "year", map: {} },
    ]),
  ],
  drop: [feeFixture("a drop of year (no year written)", [{ kind: "drop", sourceColumn: "year" }])],
  fanout: [{ label: "a fan-out (its year_joined)", tables: [], sources: {} }],
  table_id: [
    {
      label: "a child with no year of its own, under its parent's",
      tables: [
        fees([]),
        {
          sourceTable: "shift_signups",
          targetTable: "shift_signups",
          enabled: true,
          idStrategy: { kind: "auto" },
          columns: [{ kind: "org_id", targetColumn: "org_id" }],
          fkRemaps: [
            MEMBER_FK,
            {
              sourceColumn: "fee_assignment_id",
              targetColumn: "fee_assignment_id",
              resolveVia: "table_id",
              mapKey: "fee_assignments",
              onUnresolved: "fail",
            },
          ],
        },
      ],
      sources: {
        fee_assignments: [FEE_ROW],
        shift_signups: [{ id: "ss1", member_id: "m1", fee_assignment_id: "fa1" }],
      },
    },
  ],
};

function fakePorts(sources: Record<string, SourceRow[]>) {
  const written = new Map<string, TargetRow>();
  const recorded: Record<string, Map<string, string>> = {};
  const insert = (rows: TargetRow[], idMap: IdMapWrite): string[] => {
    for (const row of rows) written.set(String(row.id), row);
    const map = recorded[idMap.mapKey] ?? new Map<string, string>();
    for (const entry of idMap.entries) map.set(entry.sourceUuid, entry.targetId);
    recorded[idMap.mapKey] = map;
    return rows.map((row) => String(row.id));
  };
  const ports: RunnerPorts = {
    readSource: async (table) => sources[table] ?? [],
    writeRows: async (_table, rows, idMap) => insert(rows, idMap),
    resolveYearEvent: async () => ({ status: "missing" }),
    writeYearEventRows: async (_table, rows, idMap) => ({
      insertedIds: insert(rows, idMap),
      archivedEventIds: [],
      changedYears: [],
    }),
    loadLookup: async (key) => recorded[key] ?? new Map(),
    // No tier carries an event and nobody participates: the fixtures resolve no year event anyway.
    loadFeeTierEvents: async (tierIds) => new Map(tierIds.map((id) => [id, null])),
    loadParticipations: async () => new Set(),
    loadParentEvents: async () => new Map(),
    provisionAuthUsers: async () => new Map(),
  };
  /** The row written for `sourceId` under `mapKey`, or undefined when none was. */
  const writtenFor = (mapKey: string, sourceId: string) => {
    const targetId = recorded[mapKey]?.get(sourceId);
    return targetId === undefined ? undefined : written.get(targetId);
  };
  return { ports, writtenFor };
}

const storedYear = (value: unknown): number | null => {
  const year = Number(value);
  return value != null && value !== "" && Number.isInteger(year) ? year : null;
};

const cases = Object.entries(FIXTURES).flatMap(([kind, fixtures]) =>
  fixtures.map((fixture) => [kind, fixture.label, fixture] as const),
);

describe("the pending check waits on the year the import writes", () => {
  it.each(cases)("%s: %s", async (kind, _label, fixture) => {
    const head = members(kind === "fanout" ? [FEE_FANOUT] : []);
    const tables = [head, ...fixture.tables];
    const plan: MappingPlan = { version: 1, sourceProfile: "wafw", unmappedSourcePolicy: "warn", tables };
    const sources: Record<string, SourceRow[]> = { members: [MEMBER], ...fixture.sources };
    const { ports, writtenFor } = fakePorts(sources);

    // Before the write: every row's candidate years, for its main row and each fan-out.
    const candidatesOf = candidateYearsResolver(tables, async (table) => sources[table] ?? []);
    const expectations: {
      mapKey: string;
      targetTable: TableMapping["targetTable"];
      sourceId: string;
      yearColumn: string;
      candidates: ReadonlySet<number>;
    }[] = [];
    for (const mapping of tables) {
      const candidates = await candidatesOf(mapping);
      for (const row of sources[mapping.sourceTable] ?? []) {
        const sourceId = String(row.id);
        expectations.push({
          mapKey: mapKeyOf(mapping),
          targetTable: mapping.targetTable,
          sourceId,
          yearColumn: "year",
          candidates: candidates.main(row),
        });
        for (const fanout of mapping.fanouts ?? [])
          expectations.push({
            mapKey: fanoutKey(fanout),
            targetTable: fanout.targetTable,
            sourceId,
            yearColumn: fanout.yearColumn,
            candidates: candidates.fanout(fanout)(row),
          });
      }
    }

    // A recorded requirement is reduced before it is stored: it must build the same year.
    for (const mapping of tables) {
      const recorded = mappingOfRequirement(requirementOf(mapping));
      for (const row of sources[mapping.sourceTable] ?? []) {
        expect(builtMainYear(recorded, row), `${mapping.sourceTable} requirement`).toEqual(builtMainYear(mapping, row));
        mapping.fanouts?.forEach((fanout, i) => {
          const reduced = recorded.fanouts?.[i];
          expect(reduced && builtFanoutYear(reduced, row)).toEqual(builtFanoutYear(fanout, row));
        });
      }
    }

    const result = await runMigration(plan, "org-a", ports);

    if (UNATTRIBUTABLE_YEAR_KINDS.has(kind) && isYearEventTable("fee_assignments")) {
      expect(result.tables.find((t) => t.targetTable === "fee_assignments")).toMatchObject({
        status: "error",
        error: expect.stringContaining("cannot attribute to its camp year's event"),
      });
      for (const { mapKey, sourceId } of expectations.filter((e) => e.sourceId === FEE_ROW.id))
        expect(writtenFor(mapKey, sourceId), "a refused table writes nothing").toBeUndefined();
      return;
    }

    let refused = 0;
    for (const { mapKey, targetTable, sourceId, yearColumn, candidates } of expectations) {
      const row = writtenFor(mapKey, sourceId);
      // Copilot 4555108452: a row with no year (and so no event) is never sent to a table whose CHECK
      // requires one; it is left not attempted, and cannot be pending.
      if (candidates.size === 0 && EVENT_OR_YEAR_TABLES.has(targetTable)) {
        expect(row, `${mapKey} ${sourceId} was not sent`).toBeUndefined();
        const table = result.tables.find((t) => t.targetTable === targetTable);
        expect(table?.notAttempted?.no_annual_year, `${targetTable} not attempted`).toBeGreaterThan(0);
        refused++;
        continue;
      }
      expect(row, `${mapKey} ${sourceId} was written`).toBeDefined();
      const year = storedYear(row?.[yearColumn]);
      if (year !== null) expect([...candidates], `${mapKey} ${sourceId}`).toContain(year);
    }

    // After the write: nothing is pending in any candidate year, nor in an unrelated one. A refused row
    // has no year, so it is pending in every year until the operator fixes its source.
    const years = new Set([2099, ...expectations.flatMap((e) => [...e.candidates])]);
    const context = { sourceTables: new Set(Object.keys(sources)), attributions: new Map(), requirements: [] };
    for (const year of years) {
      const pending = await importedYearPending(year, ports, context, plan);
      expect(pending.total, `pending in ${year}`).toBe(refused);
    }
  });

  // Copilot 4550242234: the split writes 2027 into year, so the row is 2027's, not its source 2024.
  it("places a split-written year where the import writes it, not at the source year", async () => {
    const [fixture] = FIXTURES.split.slice(1);
    const mapping = fixture?.tables[0];
    if (!mapping) throw new Error("missing split fixture");
    const candidates = await candidateYearsResolver([mapping], async () => [FEE_ROW])(mapping);
    expect([...candidates.main(FEE_ROW)]).toEqual([2027]);
  });
});
