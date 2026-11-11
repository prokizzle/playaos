/**
 * The runner's camp-year steps (playa-0i3qp.11.5.16): camp-year rows wait for applications, and the
 * provisioned years are completed as the run's last step, after every event-scoped table.
 */
import { describe, expect, it, vi } from "vitest";

import { APPLICATIONS_PENDING_MESSAGE, COMPLETED_TABLES_KEY } from "./migration-camp-year-steps";
import type { MappingPlan, TableMapping } from "./migration-mapping-types";
import { type RunnerPorts, runMigration, type SourceRow, type TargetRow } from "./migration-runner";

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
  /** Commit the first camp-year row, then fail: a run that stops part-way through the table. */
  failCampYearsMidway?: boolean;
  seeded?: Record<string, Map<string, string>>;
}

function fakePorts(options: FakeOptions = {}) {
  const calls: string[] = [];
  const recorded: Record<string, Map<string, string>> = { ...options.seeded };
  const record = (key: string, entries: { sourceUuid: string; targetId: string }[]) => {
    const map = recorded[key] ?? new Map();
    for (const entry of entries) map.set(entry.sourceUuid, entry.targetId);
    recorded[key] = map;
  };
  const completeCampYears = vi.fn(async (hold: string | null) => {
    calls.push(`complete:${hold ?? "go"}`);
    return { warnings: hold ? [hold] : [] };
  });
  const writeCampYearRows = vi.fn(async (rows: { sourceUuid: string; row: TargetRow }[], mapKey: string) => {
    calls.push("camp_years");
    if (options.failCampYearsMidway) {
      record(mapKey, [{ sourceUuid: rows[0]?.sourceUuid ?? "", targetId: String(rows[0]?.row.id) }]);
      throw new Error("camp years write failed part-way");
    }
    record(
      mapKey,
      rows.map((r) => ({ sourceUuid: r.sourceUuid, targetId: String(r.row.id) })),
    );
    return { insertedIds: rows.map((r) => String(r.row.id)), refused: 0, warnings: [] };
  });
  const ports: RunnerPorts = {
    readSource: async (table) => SOURCES[table] ?? [],
    writeRows: async (table, rows) => {
      if (table === "applications" && options.failApplications) throw new Error("applications write failed");
      calls.push(table);
      return rows.map((r) => String(r.id));
    },
    recordMappings: async (key, entries) => record(key, entries),
    loadLookup: async (key) => recorded[key] ?? new Map(),
    provisionAuthUsers: async () => new Map(),
    writeCampYearRows,
    completeCampYears,
    resolveYearEvent: async () => ({ status: "matched", event: { id: "event-2072", name: "2072", status: "draft" } }),
    writeWidgetRows: async (rows) => {
      calls.push("givebutter_widgets");
      return { insertedIds: rows.map((r) => String(r.id)), archivedEventIds: [] };
    },
  };
  return { ports, calls, recorded, writeCampYearRows, completeCampYears };
}

const campYearsResult = (result: Awaited<ReturnType<typeof runMigration>>) =>
  result.tables.find((t) => t.targetTable === "member_camp_years");

describe("runMigration camp years", () => {
  it("writes camp years after applications, widgets on the draft event, and completes the years last", async () => {
    const { ports, calls, recorded } = fakePorts();
    const result = await runMigration(plan([PROFILES, APPLICATIONS, CAMP_YEARS, WIDGETS]), "org-1", ports);

    expect(calls).toEqual(["profiles", "applications", "camp_years", "givebutter_widgets", "complete:go"]);
    expect(recorded[COMPLETED_TABLES_KEY]?.has("applications")).toBe(true);
    expect(campYearsResult(result)).toMatchObject({ status: "done", inserted: 1 });
  });

  it("leaves camp years unmapped when applications fail, and holds completion", async () => {
    const { ports, calls, recorded, writeCampYearRows } = fakePorts({ failApplications: true });
    const result = await runMigration(plan([PROFILES, APPLICATIONS, CAMP_YEARS]), "org-1", ports);

    expect(writeCampYearRows).not.toHaveBeenCalled();
    expect(recorded.member_camp_years).toBeUndefined();
    expect(recorded[COMPLETED_TABLES_KEY]?.has("applications")).toBe(false);
    expect(campYearsResult(result)).toMatchObject({ status: "error", error: APPLICATIONS_PENDING_MESSAGE });
    expect(calls.at(-1)).toMatch(/^complete:Imported camp years stay planning until every table imports/);
    expect(result.warnings?.[0]).toMatch(/failed: applications, member_camp_years/);
  });

  it("a camp-years-only rerun waits for applications that never finished", async () => {
    const { ports, writeCampYearRows } = fakePorts();
    const result = await runMigration(plan([PROFILES, APPLICATIONS, CAMP_YEARS]), "org-1", ports, {
      only: new Set(["member_camp_years"]),
    });
    expect(writeCampYearRows).not.toHaveBeenCalled();
    expect(campYearsResult(result)).toMatchObject({ status: "error", error: APPLICATIONS_PENDING_MESSAGE });
  });

  it("a retry after applications finished in an earlier run writes the camp years", async () => {
    const first = fakePorts({ failApplications: true });
    await runMigration(plan([PROFILES, APPLICATIONS, CAMP_YEARS]), "org-1", first.ports);
    expect(first.recorded.member_camp_years).toBeUndefined();

    // The retry: applications now import, then a camp-years-only run sees their recorded completion.
    const retry = fakePorts({ seeded: first.recorded });
    await runMigration(plan([PROFILES, APPLICATIONS, CAMP_YEARS]), "org-1", retry.ports, {
      only: new Set(["applications"]),
    });
    const later = fakePorts({ seeded: retry.recorded });
    const result = await runMigration(plan([PROFILES, APPLICATIONS, CAMP_YEARS]), "org-1", later.ports, {
      only: new Set(["member_camp_years"]),
    });
    expect(later.writeCampYearRows).toHaveBeenCalledTimes(1);
    expect(later.recorded.member_camp_years?.size).toBe(1);
    expect(campYearsResult(result)).toMatchObject({ status: "done" });
    expect(later.calls.at(-1)).toBe("complete:go");
  });

  it("a retry scoped to other tables does not complete a year whose camp years stopped part-way", async () => {
    const all = plan([PROFILES, APPLICATIONS, CAMP_YEARS, WIDGETS]);
    const first = fakePorts({ failCampYearsMidway: true });
    await runMigration(all, "org-1", first.ports);
    expect(first.recorded.member_camp_years?.size).toBe(1);
    expect(first.recorded[COMPLETED_TABLES_KEY]?.has("member_camp_years")).toBe(false);

    // Retrying only applications fails nothing, but camp years never finished: the year stays draft.
    const retry = fakePorts({ seeded: first.recorded });
    const scoped = await runMigration(all, "org-1", retry.ports, { only: new Set(["applications"]) });
    expect(retry.calls.at(-1)).toMatch(/^complete:.*not yet imported: member_camp_years/);
    expect(scoped.warnings?.[0]).toMatch(/not yet imported: member_camp_years/);

    // A full clean retry imports every table and completes the year.
    const full = fakePorts({ seeded: retry.recorded });
    await runMigration(all, "org-1", full.ports);
    expect(full.calls.at(-1)).toBe("complete:go");
  });

  it("holds completion for an enabled table that has never run", async () => {
    const { ports, calls } = fakePorts();
    await runMigration(plan([PROFILES, CAMP_YEARS, WIDGETS]), "org-1", ports, {
      only: new Set(["profiles", "member_camp_years"]),
    });
    expect(calls.at(-1)).toMatch(/not yet imported: givebutter_widgets/);
  });

  it("a plan without applications writes camp years at once", async () => {
    const { ports, writeCampYearRows } = fakePorts();
    await runMigration(plan([PROFILES, CAMP_YEARS]), "org-1", ports);
    expect(writeCampYearRows).toHaveBeenCalledTimes(1);
  });

  it("holds completion when the run is cancelled", async () => {
    const controller = new AbortController();
    const { ports, completeCampYears } = fakePorts();
    ports.writeRows = async (_table, rows) => {
      controller.abort();
      return rows.map((r) => String(r.id));
    };
    await runMigration(plan([PROFILES, CAMP_YEARS]), "org-1", ports, { signal: controller.signal });
    expect(completeCampYears).toHaveBeenCalledWith(expect.stringMatching(/the run was cancelled/));
  });

  it("puts completion warnings on the camp-year table result", async () => {
    const { ports } = fakePorts();
    ports.completeCampYears = async () => ({ warnings: ["Camp year 2072 stays planning: conflict."] });
    const events: string[] = [];
    const result = await runMigration(plan([PROFILES, CAMP_YEARS]), "org-1", ports, {
      onProgress: (event) => {
        if (event.type === "table_done" && event.result.targetTable === "member_camp_years")
          events.push((event.result.warnings ?? []).join("|"));
      },
    });
    expect(campYearsResult(result)?.warnings).toEqual(["Camp year 2072 stays planning: conflict."]);
    expect(result.warnings).toBeUndefined();
    expect(events.at(-1)).toBe("Camp year 2072 stays planning: conflict.");
  });
});
