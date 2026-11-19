/**
 * The runner's camp-year steps (playa-0i3qp.11.5.16, playa-0i3qp.11.5.13). The years are opened (or
 * resolved) before any table runs. Camp-year rows wait, per year, until applications finished this run
 * or every applications source row for the year is mapped. The importer never completes a year.
 */
import { describe, expect, it, vi } from "vitest";

import { APPLICATIONS_PENDING_REASON } from "./migration-camp-year-steps";
import type { IdMapWrite } from "./migration-id-map-write";
import { isReservedKey, KEY_TABLE_KEY, tableBindingId } from "./migration-key-bindings";
import type { MappingPlan, TableMapping } from "./migration-mapping-types";
import { RunPrerequisiteError } from "./migration-run-errors";
import { type RunnerPorts, runMigration, type SourceRow, type TargetRow } from "./migration-runner";
import type { YearRefusal } from "./migration-year-event";

const PROFILES: TableMapping = {
  sourceTable: "members",
  targetTable: "profiles",
  enabled: true,
  idStrategy: { kind: "source_column", column: "auth_user_id" },
  columns: [{ kind: "org_id", targetColumn: "org_id" }],
  fkRemaps: [],
};

const memberFk = {
  sourceColumn: "member_id",
  targetColumn: "user_id",
  resolveVia: "member_id_to_profile_id",
  onUnresolved: "skip_row",
} as const;

const APPLICATIONS: TableMapping = {
  sourceTable: "applications",
  targetTable: "applications",
  enabled: true,
  idStrategy: { kind: "auto" },
  columns: [
    { kind: "org_id", targetColumn: "org_id" },
    { kind: "copy", sourceColumn: "year", targetColumn: "year" },
  ],
  fkRemaps: [memberFk],
};

const CAMP_YEARS: TableMapping = {
  sourceTable: "member_camp_years",
  targetTable: "member_camp_years",
  enabled: true,
  idStrategy: { kind: "auto" },
  columns: [
    { kind: "org_id", targetColumn: "org_id" },
    { kind: "copy", sourceColumn: "year", targetColumn: "year" },
  ],
  fkRemaps: [memberFk],
};

const WIDGETS: TableMapping = {
  sourceTable: "givebutter_widgets",
  targetTable: "givebutter_widgets",
  enabled: true,
  idStrategy: { kind: "auto" },
  columns: [
    { kind: "org_id", targetColumn: "org_id" },
    { kind: "copy", sourceColumn: "year", targetColumn: "year" },
  ],
  fkRemaps: [],
};

const plan = (tables: TableMapping[]): MappingPlan => ({
  version: 1,
  sourceProfile: "wafw",
  unmappedSourcePolicy: "warn",
  tables,
});

const SOURCES: Record<string, SourceRow[]> = {
  members: [{ id: "m1", auth_user_id: "u1" }],
  applications: [{ id: "a1", member_id: "m1", year: 2072 }],
  member_camp_years: [{ id: "y1", member_id: "m1", year: 2072 }],
  givebutter_widgets: [{ id: "w1", year: 2072 }],
};

interface FakeOptions {
  failApplications?: boolean;
  seeded?: Record<string, Map<string, string>>;
  /** Years the provision (or resolve) step refuses, with why. Their camp-year rows are refused too. */
  refusedYears?: Map<number, YearRefusal>;
  /** The provision step itself fails. */
  failProvision?: boolean;
  sources?: Record<string, SourceRow[]>;
}

const ORG = "org-1";

/** A prior run's profiles, under the members key it bound to profiles as it wrote them (#2512). */
const priorMembers = (): Record<string, Map<string, string>> => ({
  members: new Map([["m1", "u1"]]),
  [KEY_TABLE_KEY]: new Map([["members", tableBindingId("profiles")]]),
});

function fakePorts(options: FakeOptions = {}) {
  const calls: string[] = [];
  const recorded: Record<string, Map<string, string>> = Object.fromEntries(
    Object.entries(options.seeded ?? {}).map(([key, map]) => [key, new Map(map)]),
  );
  const refusedYears = options.refusedYears ?? new Map<number, YearRefusal>();
  const record = (key: string, entries: { sourceUuid: string; targetId: string }[], table?: string) => {
    // The real writers bind a key to its table with its first rows (#2512); the first binding stays.
    if (table && entries.length > 0 && !isReservedKey(key)) {
      const bindings = recorded[KEY_TABLE_KEY] ?? new Map();
      if (!bindings.has(key)) bindings.set(key, tableBindingId(table));
      recorded[KEY_TABLE_KEY] = bindings;
    }
    const map = recorded[key] ?? new Map();
    // Insert-only, as `recordMappings` is: an existing key keeps its first value.
    for (const entry of entries) if (!map.has(entry.sourceUuid)) map.set(entry.sourceUuid, entry.targetId);
    recorded[key] = map;
  };
  const writeCampYearRows = vi.fn(async (rows: { sourceUuid: string; row: TargetRow }[], mapKey: string) => {
    calls.push("camp_years");
    const kept = rows.filter((r) => !refusedYears.has(Number(r.row.year)));
    record(
      mapKey,
      kept.map((r) => ({ sourceUuid: r.sourceUuid, targetId: String(r.row.id) })),
      "member_camp_years",
    );
    const closed = rows.filter((r) => refusedYears.get(Number(r.row.year))?.closed).length;
    return {
      insertedIds: kept.map((r) => String(r.row.id)),
      refused: rows.length - kept.length,
      closed,
      warnings: [],
    };
  });
  const provisionCampYears = vi.fn(async () => {
    calls.push("provision");
    if (options.failProvision) throw new Error("lock timeout");
    return {
      refused: refusedYears,
      warnings: [...refusedYears].map(([year]) => `Camp year ${year} was not opened.`),
    };
  });
  const resolveCampYears = vi.fn(async () => {
    calls.push("resolve");
    if (options.failProvision) throw new Error("lock timeout");
    return {
      refused: refusedYears,
      warnings: [...refusedYears].map(([year]) => `Camp year ${year} cannot take rows.`),
    };
  });
  const written: Record<string, TargetRow[]> = {};
  // The writer records id-map entries in its own transaction (playa-0i3qp.11.115).
  const write = (table: string, rows: TargetRow[], idMap: IdMapWrite) => {
    if (table === "applications" && options.failApplications) throw new Error("applications write failed");
    calls.push(table);
    written[table] = [...(written[table] ?? []), ...rows];
    const insertedIds = rows.map((r) => String(r.id));
    record(idMap.mapKey, [...idMap.entries], table);
    return insertedIds;
  };
  const sources = { ...SOURCES, ...options.sources };
  const ports: RunnerPorts = {
    readSource: async (table) => sources[table] ?? [],
    writeRows: async (table, rows, idMap) => write(table, rows, idMap),
    loadLookup: async (key) => new Map(recorded[key] ?? []),
    provisionAuthUsers: async () => new Map(),
    writeCampYearRows,
    provisionCampYears,
    resolveCampYears,
    resolveYearEvent: async (year) => ({
      status: "mapped",
      event: { id: `event-${year}`, name: String(year), status: "draft" },
    }),
    writeYearEventRows: async (table, rows, idMap) => ({
      insertedIds: write(table, rows, idMap),
      archivedEventIds: [],
      changedYears: [],
    }),
  };
  return { ports, calls, recorded, written, writeCampYearRows, provisionCampYears, resolveCampYears };
}

const campYearsResult = (result: Awaited<ReturnType<typeof runMigration>>) =>
  result.tables.find((t) => t.targetTable === "member_camp_years");

const heldWarning = (year: number, count = 1) =>
  `${count} camp year row(s) for ${year} were not imported: ${APPLICATIONS_PENDING_REASON}.`;

const ALL = [PROFILES, APPLICATIONS, CAMP_YEARS, WIDGETS];

describe("runMigration camp years", () => {
  it("opens the years first, writes camp years after applications, and completes nothing", async () => {
    const { ports, calls, written } = fakePorts();
    const result = await runMigration(plan(ALL), ORG, ports);

    expect(calls).toEqual(["provision", "profiles", "applications", "camp_years", "givebutter_widgets"]);
    expect(written.applications?.map((r) => [r.event_id, r.year])).toEqual([["event-2072", 2072]]);
    expect(written.givebutter_widgets?.map((r) => r.event_id)).toEqual(["event-2072"]);
    expect(campYearsResult(result)).toMatchObject({ status: "done", inserted: 1 });
    // No port can complete, publish or archive a year.
    expect(Object.keys(ports).filter((name) => /complete|credit|archive|finali[sz]e/i.test(name))).toEqual([]);
  });

  it("opens the years on a retry scoped to another table, so it still attributes", async () => {
    const { ports, provisionCampYears, written } = fakePorts({ seeded: priorMembers() });
    await runMigration(plan(ALL), ORG, ports, { only: new Set(["applications"]) });

    expect(provisionCampYears).toHaveBeenCalledTimes(1);
    expect(written.applications?.map((r) => r.event_id)).toEqual(["event-2072"]);
  });

  it("records the import's provenance once the years are open, and only then", async () => {
    const { ports, calls } = fakePorts();
    const recordImportProvenance = vi.fn(async () => {
      calls.push("provenance");
    });
    const runPlan = plan(ALL);
    await runMigration(runPlan, ORG, { ...ports, recordImportProvenance });

    expect(recordImportProvenance).toHaveBeenCalledWith(runPlan);
    expect(calls.slice(0, 2)).toEqual(["provision", "provenance"]);
  });

  // Copilot (c88c97958): an earlier run's requirements marker would hide a new mapping's rows.
  it("aborts before any table write when recording provenance fails", async () => {
    const { ports, written } = fakePorts({ seeded: priorMembers() });
    const run = runMigration(plan(ALL), ORG, {
      ...ports,
      recordImportProvenance: vi.fn(async () => {
        throw new Error("lease lost");
      }),
    });
    await expect(run).rejects.toMatchObject({ name: "RunPrerequisiteError", reason: "provenance_unrecorded" });
    expect(written).toEqual({});
  });

  // Copilot round six: id maps are org-wide, so a second project's ids would land beside the first's.
  it("refuses a run from another project before opening a year or writing a row", async () => {
    const { ports, written, recorded, provisionCampYears } = fakePorts({
      seeded: priorMembers(),
    });
    const recordImportProvenance = vi.fn(async () => undefined);
    const mismatch = new RunPrerequisiteError("source_project_mismatch", "imported from another project");
    const run = runMigration(plan(ALL), ORG, {
      ...ports,
      checkImportOrigin: vi.fn(async () => {
        throw mismatch;
      }),
      recordImportProvenance,
    });

    await expect(run).rejects.toBe(mismatch);
    expect(provisionCampYears).not.toHaveBeenCalled();
    expect(recordImportProvenance).not.toHaveBeenCalled();
    expect(written).toEqual({});
    expect(recorded).toEqual(priorMembers());
  });

  it("records provenance even when the years cannot be opened, since other tables still import", async () => {
    const failed = fakePorts({ failProvision: true });
    const recordImportProvenance = vi.fn(async () => undefined);
    await runMigration(plan(ALL), ORG, { ...failed.ports, recordImportProvenance });
    expect(recordImportProvenance).toHaveBeenCalledTimes(1);
  });

  it("resolves, rather than opens, the years for a plan that imports no camp years", async () => {
    const { ports, calls, provisionCampYears, resolveCampYears } = fakePorts();
    await runMigration(plan([PROFILES, APPLICATIONS]), ORG, ports);

    expect(provisionCampYears).not.toHaveBeenCalled();
    expect(resolveCampYears).toHaveBeenCalledTimes(1);
    expect(calls[0]).toBe("resolve");
  });

  it("refuses a year whose opening was refused in every year-keyed table, with the provision warning", async () => {
    const refusedYears = new Map([[2072, { reason: "2072 has no single event to write to", closed: false }]]);
    const { ports, written } = fakePorts({ refusedYears });
    const result = await runMigration(plan(ALL), ORG, ports);

    expect(written.applications).toBeUndefined();
    expect(written.givebutter_widgets).toBeUndefined();
    expect(result.tables.find((t) => t.targetTable === "applications")?.warnings).toEqual([
      "Applications for 2072 were not imported (1 row(s)): 2072 has no single event to write to.",
    ]);
    expect(result.warnings).toContain("Camp year 2072 was not opened.");
  });

  it("fails the year-keyed tables when the years cannot be opened", async () => {
    const { ports, written } = fakePorts({ failProvision: true });
    const result = await runMigration(plan(ALL), ORG, ports);

    expect(written.applications).toBeUndefined();
    expect(result.tables.find((t) => t.targetTable === "applications")).toMatchObject({
      status: "error",
      error: "applications was not imported: the camp years could not be opened (lock timeout)",
    });
    expect(result.warnings?.[0]).toMatch(/^Camp years were not opened: .*lock timeout/);
  });

  it("a plan without applications writes camp years at once", async () => {
    const { ports, writeCampYearRows } = fakePorts();
    await runMigration(plan([PROFILES, CAMP_YEARS]), ORG, ports);
    expect(writeCampYearRows).toHaveBeenCalledTimes(1);
  });
});

describe("runMigration applications-first gate", () => {
  const tables = plan([PROFILES, APPLICATIONS, CAMP_YEARS]);

  it("holds the year's camp-year rows, unmapped, when applications fail this run", async () => {
    const { ports, recorded, writeCampYearRows } = fakePorts({ failApplications: true });
    const result = await runMigration(tables, ORG, ports);

    expect(writeCampYearRows).toHaveBeenCalledWith([], "member_camp_years");
    expect(recorded.member_camp_years?.size ?? 0).toBe(0);
    // Held rows are left for a re-run, so the table is incomplete, not done.
    expect(campYearsResult(result)).toMatchObject({ status: "incomplete", inserted: 0, skipped: 1 });
    expect(campYearsResult(result)?.unfinished).toEqual([heldWarning(2072)]);
  });

  it("holds on a camp-years-only rerun while an applications source row is unmapped", async () => {
    const { ports, writeCampYearRows } = fakePorts({ seeded: priorMembers() });
    const result = await runMigration(tables, ORG, ports, { only: new Set(["member_camp_years"]) });
    expect(writeCampYearRows).toHaveBeenCalledWith([], "member_camp_years");
    expect(campYearsResult(result)?.unfinished).toEqual([heldWarning(2072)]);
  });

  it("releases a camp-years-only rerun once every applications row for the year is mapped", async () => {
    const first = fakePorts({ failApplications: true });
    await runMigration(tables, ORG, first.ports);
    const apps = fakePorts({ seeded: first.recorded });
    await runMigration(tables, ORG, apps.ports, { only: new Set(["applications"]) });

    const years = fakePorts({ seeded: apps.recorded });
    const result = await runMigration(tables, ORG, years.ports, { only: new Set(["member_camp_years"]) });
    expect(years.recorded.member_camp_years?.size).toBe(1);
    expect(campYearsResult(result)).toMatchObject({ status: "done", inserted: 1 });
  });

  it("holds when applications are disabled and unmapped: turning them off cannot release the rows", async () => {
    const disabled = plan([PROFILES, { ...APPLICATIONS, enabled: false }, CAMP_YEARS]);
    const { ports, writeCampYearRows } = fakePorts();
    await runMigration(disabled, ORG, ports);
    expect(writeCampYearRows).toHaveBeenCalledWith([], "member_camp_years");
  });

  it("holds only the years with unmapped applications", async () => {
    const sources = {
      applications: [...(SOURCES.applications ?? []), { id: "a2", member_id: "m1", year: 2073 }],
      member_camp_years: [...(SOURCES.member_camp_years ?? []), { id: "y2", member_id: "m1", year: 2073 }],
    };
    // 2072's application was imported earlier; 2073's was not.
    const seeded = { ...priorMembers(), applications: new Map([["a1", "app-1"]]) };
    const { ports, writeCampYearRows } = fakePorts({ sources, seeded });
    const result = await runMigration(tables, ORG, ports, { only: new Set(["member_camp_years"]) });

    expect(writeCampYearRows.mock.calls[0]?.[0].map((entry) => entry.row.year)).toEqual([2072]);
    expect(campYearsResult(result)).toMatchObject({ inserted: 1, skipped: 1 });
    expect(campYearsResult(result)?.unfinished).toEqual([heldWarning(2073)]);
  });

  // 22 (#2512): a year is released only when its applications have nothing retryable left. A camp-year
  // row written first creates its participation as legacy_unknown, which the applications re-run never
  // revisits.
  it("holds a year with a retryable application row, then writes it once the re-run repairs it", async () => {
    const orphan = { applications: [...(SOURCES.applications ?? []), { id: "a2", member_id: "m-gone", year: 2072 }] };
    const first = fakePorts({ sources: orphan });
    const held = await runMigration(tables, ORG, first.ports);
    expect(held.tables.find((t) => t.targetTable === "applications")).toMatchObject({
      status: "incomplete",
      notAttempted: { fk_unresolved: 1 },
    });
    expect(first.writeCampYearRows).toHaveBeenCalledWith([], "member_camp_years");
    expect(campYearsResult(held)).toMatchObject({ status: "incomplete", unfinished: [heldWarning(2072)] });

    // The source is repaired: the orphan's member exists now.
    const repaired = {
      ...orphan,
      members: [...(SOURCES.members ?? []), { id: "m-gone", auth_user_id: "u-gone" }],
    };
    const second = fakePorts({ sources: repaired, seeded: first.recorded });
    const rerun = await runMigration(tables, ORG, second.ports);
    expect(second.calls.indexOf("applications")).toBeLessThan(second.calls.indexOf("camp_years"));
    expect(rerun.tables.find((t) => t.targetTable === "applications")).toMatchObject({ status: "done", inserted: 1 });
    expect(campYearsResult(rerun)).toMatchObject({ status: "done", inserted: 1 });
  });

  it("releases a year whose only unwritten application row is final", async () => {
    const closed = { reason: "2073 is finalized in PlayaOS, so its event is read-only", closed: true };
    const sources = {
      applications: [...(SOURCES.applications ?? []), { id: "a2", member_id: "m1", year: 2073 }],
      member_camp_years: [...(SOURCES.member_camp_years ?? []), { id: "y2", member_id: "m1", year: 2073 }],
    };
    const { ports, writeCampYearRows } = fakePorts({ sources, refusedYears: new Map([[2073, closed]]) });
    const result = await runMigration(tables, ORG, ports);

    expect(result.tables.find((t) => t.targetTable === "applications")).toMatchObject({
      status: "done",
      notAttempted: { year_closed: 1 },
    });
    expect(writeCampYearRows.mock.calls[0]?.[0].map((entry) => entry.row.year)).toEqual([2072, 2073]);
    expect(campYearsResult(result)).toMatchObject({ status: "done", inserted: 1, notAttempted: { year_closed: 1 } });
  });

  // Copilot (#2512): a closed year's rows are final, so it never waits, even while another year's
  // applications are left for a re-run.
  it("never holds a closed year's camp-year rows for its unmapped applications", async () => {
    const closed = { reason: "2073 is finalized in PlayaOS, so its event is read-only", closed: true };
    const sources = {
      applications: [
        ...(SOURCES.applications ?? []),
        { id: "a2", member_id: "m1", year: 2073 },
        { id: "a3", member_id: "m-gone", year: 2072 },
      ],
      member_camp_years: [...(SOURCES.member_camp_years ?? []), { id: "y2", member_id: "m1", year: 2073 }],
    };
    const { ports, writeCampYearRows } = fakePorts({ sources, refusedYears: new Map([[2073, closed]]) });
    const result = await runMigration(tables, ORG, ports);

    expect(result.tables.find((t) => t.targetTable === "applications")).toMatchObject({
      status: "incomplete",
      notAttempted: { fk_unresolved: 1, year_closed: 1 },
    });
    // 2072 waits for its applications; 2073 goes to the writer, which closes it.
    expect(writeCampYearRows.mock.calls[0]?.[0].map((entry) => entry.row.year)).toEqual([2073]);
    expect(campYearsResult(result)).toMatchObject({
      status: "incomplete",
      notAttempted: { held_year: 1, year_closed: 1 },
      unfinished: [heldWarning(2072)],
    });
  });

  describe("applications written by a fan-out", () => {
    const FANOUT_PROFILES: TableMapping = {
      ...PROFILES,
      fanouts: [
        {
          sourceColumn: "application_status",
          targetTable: "applications",
          whenNull: "skip",
          parentUserIdColumn: "user_id",
          yearColumn: "year",
          yearFrom: "year_joined_or_created_at",
          columns: [{ kind: "org_id", targetColumn: "org_id" }],
        },
      ],
    };
    const sources = { members: [{ id: "m1", auth_user_id: "u1", application_status: "approved", year_joined: 2072 }] };
    const fanoutTables = plan([FANOUT_PROFILES, CAMP_YEARS]);

    it("holds camp years when the fan-out failed", async () => {
      const run = fakePorts({ sources, failApplications: true });
      const result = await runMigration(fanoutTables, ORG, run.ports);
      expect(result.tables.find((t) => t.targetTable === "profiles")?.status).toBe("error");
      expect(run.writeCampYearRows).toHaveBeenCalledWith([], "member_camp_years");
      expect(campYearsResult(result)?.unfinished).toEqual([heldWarning(2072)]);
    });

    it("holds a camp-years-only retry until the fan-out's parent row is mapped", async () => {
      const retry = fakePorts({ sources, seeded: priorMembers() });
      const result = await runMigration(fanoutTables, ORG, retry.ports, { only: new Set(["member_camp_years"]) });
      expect(retry.writeCampYearRows).toHaveBeenCalledWith([], "member_camp_years");
      expect(campYearsResult(result)?.unfinished).toEqual([heldWarning(2072)]);
    });

    it("writes camp years once the fan-out imported the year's applications", async () => {
      const run = fakePorts({ sources });
      await runMigration(fanoutTables, ORG, run.ports);
      expect(run.written.applications).toHaveLength(1);
      expect(run.writeCampYearRows.mock.calls[0]?.[0]).toHaveLength(1);
    });
  });
});
