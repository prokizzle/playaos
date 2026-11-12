/**
 * How the runner sets `event_id` on the year-keyed tables (playa-0i3qp.11.5.13): group A tables take
 * their camp year's event, the annual-only tables are written with `event_id` NULL whatever the
 * source or plan says, and a dues line that names a fee tier takes its tier's event.
 */
import { describe, expect, it } from "vitest";

import type { IdMapWrite } from "./migration-id-map-write";
import type { MappingPlan, TableMapping } from "./migration-mapping-types";
import { type RunnerPorts, runMigration, type SourceRow, type TargetRow } from "./migration-runner";

const table = (name: string, extra: TableMapping["columns"] = []): TableMapping => ({
  sourceTable: name,
  targetTable: name as TableMapping["targetTable"],
  enabled: true,
  idStrategy: { kind: "auto" },
  columns: [
    { kind: "org_id", targetColumn: "org_id" },
    { kind: "copy", sourceColumn: "year", targetColumn: "year" },
    ...extra,
  ],
  fkRemaps: [],
});

const plan = (tables: TableMapping[]): MappingPlan => ({
  version: 1,
  sourceProfile: "wafw",
  unmappedSourcePolicy: "warn",
  tables,
});

function fakePorts(
  sources: Record<string, SourceRow[]>,
  feeTierEvents = new Map<string, string | null>(),
  archivedEventIds: string[] = [],
  changedAtWrite: number[] = [],
) {
  const recorded: Record<string, string[]> = {};
  const written: Record<string, TargetRow[]> = {};
  // The writer records id-map entries for the rows it inserted, in its own transaction (playa-0i3qp.11.115).
  const write = (name: string, rows: TargetRow[], idMap: IdMapWrite) => {
    written[name] = [...(written[name] ?? []), ...rows];
    const insertedIds = rows.map((r) => String(r.id));
    const mapped = idMap.entries.filter((e) => insertedIds.includes(e.targetId)).map((e) => e.sourceUuid);
    if (mapped.length > 0) recorded[idMap.mapKey] = [...(recorded[idMap.mapKey] ?? []), ...mapped];
    return insertedIds;
  };
  const ports: RunnerPorts = {
    readSource: async (name) => sources[name] ?? [],
    writeRows: async (name, rows, idMap) => write(name, rows, idMap),
    loadLookup: async () => new Map(),
    provisionAuthUsers: async () => new Map(),
    resolveYearEvent: async (year) => {
      if (year === 2072) return { status: "mapped", event: { id: "event-2072", name: "2072", status: "draft" } };
      if (year === 2073) return { status: "blocked", reason: "its mapping names no event" };
      if (year === 2074)
        return { status: "mapped", event: { id: "event-2074", name: "Burn 2074", status: "archived" } };
      return { status: "missing" };
    },
    // Tiers imported earlier this run count, as the real lookup reads the target table.
    loadFeeTierEvents: async (ids) =>
      new Map([
        ...[...feeTierEvents].filter(([id]) => ids.includes(id)),
        ...(written.fee_tiers ?? [])
          .filter((row) => ids.includes(String(row.id)))
          .map((row): [string, string | null] => [String(row.id), (row.event_id as string | null) ?? null]),
      ]),
    // As the real writer: each row is checked against its guards, else its own event_id, and a year
    // in `changedAtWrite` stands for one whose camp-year event changed after attribution read it.
    writeYearEventRows: async (name, rows, idMap, guards, years) => {
      const checked = rows.map((row, i) => guards?.[i] ?? [row.event_id]);
      const changedYears = [
        ...new Set((years ?? []).flatMap((c) => (c && changedAtWrite.includes(c.year) ? [c.year] : []))),
      ];
      return {
        insertedIds: write(
          name,
          rows.filter((_row, i) => {
            const year = years?.[i]?.year;
            if (year !== undefined && changedYears.includes(year)) return false;
            return !checked[i]?.some((id) => archivedEventIds.includes(String(id)));
          }),
          idMap,
        ),
        archivedEventIds: archivedEventIds.filter((id) => checked.some((ids) => ids.includes(id))),
        changedYears,
      };
    },
  };
  return { ports, written, recorded };
}

const resultOf = (result: Awaited<ReturnType<typeof runMigration>>, name: string) =>
  result.tables.find((t) => t.targetTable === name);

describe("runMigration year-keyed tables", () => {
  it("attributes shifts and important dates to their year's event and leaves an unmapped year annual", async () => {
    const { ports, written } = fakePorts({
      shifts: [
        { id: "s1", year: 2072 },
        { id: "s2", year: 2071 },
      ],
      important_dates: [{ id: "d1", year: 2072 }],
    });
    await runMigration(plan([table("shifts"), table("important_dates")]), "org-1", ports);

    expect(written.shifts?.map((r) => [r.year, r.event_id])).toEqual([
      [2072, "event-2072"],
      [2071, null],
    ]);
    expect(written.important_dates?.map((r) => r.event_id)).toEqual(["event-2072"]);
  });

  it.each(["meetings", "documents", "email_broadcasts"])(
    "writes %s with event_id NULL even when the source row carries one",
    async (name) => {
      const { ports, written } = fakePorts({ [name]: [{ id: "r1", year: 2072, event_id: "source-event" }] });
      await runMigration(plan([table(name)]), "org-1", ports);

      expect(written[name]?.map((r) => r.event_id)).toEqual([null]);
    },
  );

  it.each(["meetings", "dues_payments", "shifts"])("refuses a plan that maps %s.event_id", async (name) => {
    const { ports, written } = fakePorts({ [name]: [{ id: "r1", year: 2072, event_id: "source-event" }] });
    const result = await runMigration(
      plan([table(name, [{ kind: "copy", sourceColumn: "event_id", targetColumn: "event_id" }])]),
      "org-1",
      ports,
    );

    expect(written[name]).toBeUndefined();
    expect(resultOf(result, name)).toMatchObject({
      status: "error",
      error: `${name}.event_id is set by the importer from the camp year; remove its mapping`,
    });
  });

  it("gives a dues line its fee tier's event, refuses one whose tier is not in the org, and keeps a tierless line annual", async () => {
    const { ports, written } = fakePorts(
      {
        dues_payments: [
          { id: "p1", year: 2072, fee_tier_id: "tier-a" },
          { id: "p2", year: 2072, fee_tier_id: "tier-gone" },
          { id: "p3", year: 2072, fee_tier_id: null },
        ],
      },
      new Map([["tier-a", "event-of-tier-a"]]),
    );
    const result = await runMigration(
      plan([table("dues_payments", [{ kind: "copy", sourceColumn: "fee_tier_id", targetColumn: "fee_tier_id" }])]),
      "org-1",
      ports,
    );

    expect(written.dues_payments?.map((r) => [r.fee_tier_id, r.event_id])).toEqual([
      ["tier-a", "event-of-tier-a"],
      [null, null],
    ]);
    expect(resultOf(result, "dues_payments")).toMatchObject({
      inserted: 2,
      skipped: 1,
      warnings: ["1 dues line(s) were not imported: their fee tier is not in this organization."],
    });
  });

  it("finds a dues line's fee tier when the source spells its uuid in uppercase", async () => {
    // Before: the tier lookup returns lowercase ids, so an uppercase source id missed it and was refused.
    const tierId = "aaaaaaaa-1111-4111-8111-bbbbbbbbbbbb";
    const { ports, written } = fakePorts(
      { dues_payments: [{ id: "p1", year: 2072, fee_tier_id: tierId.toUpperCase() }] },
      new Map([[tierId, "event-of-tier"]]),
    );
    const result = await runMigration(
      plan([table("dues_payments", [{ kind: "copy", sourceColumn: "fee_tier_id", targetColumn: "fee_tier_id" }])]),
      "org-1",
      ports,
    );

    expect(written.dues_payments?.map((r) => [r.fee_tier_id, r.event_id])).toEqual([[tierId, "event-of-tier"]]);
    expect(resultOf(result, "dues_payments")).toMatchObject({ inserted: 1, skipped: 0 });
  });

  it("writes no row of a year mapped after attribution read it as unmapped, and records no id-map entry", async () => {
    // Before: 2071 resolved `missing`, a concurrent run mapped it, and its rows went in with event_id
    // NULL and an id-map entry, so no later run ever attributed them.
    const { ports, written, recorded } = fakePorts(
      {
        shifts: [
          { id: "s1", year: 2072 },
          { id: "s2", year: 2071 },
        ],
      },
      new Map(),
      [],
      [2071],
    );
    const result = await runMigration(plan([table("shifts")]), "org-1", ports);

    expect(written.shifts?.map((r) => [r.year, r.event_id])).toEqual([[2072, "event-2072"]]);
    expect(recorded.shifts).toEqual(["s1"]);
    expect(resultOf(result, "shifts")?.warnings).toEqual([
      "Shifts for 2071 were not imported (1 row(s)): its camp year's event changed during the import; run the import again.",
    ]);
  });

  it("imports fee tiers before dues lines, so a fresh import's line finds its preserved tier", async () => {
    // Before: dues_payments ran first, its tier did not exist yet, and the line was refused.
    const tiers: TableMapping = { ...table("fee_tiers"), idStrategy: { kind: "source_column", column: "id" } };
    const dues = table("dues_payments", [{ kind: "copy", sourceColumn: "fee_tier_id", targetColumn: "fee_tier_id" }]);
    const { ports, written } = fakePorts({
      dues_payments: [{ id: "p1", year: 2072, fee_tier_id: "11111111-1111-4111-8111-111111111111" }],
      fee_tiers: [{ id: "11111111-1111-4111-8111-111111111111", year: 2072 }],
    });
    const result = await runMigration(plan([dues, tiers]), "org-1", ports);

    expect(written.dues_payments?.map((r) => r.event_id)).toEqual(["event-2072"]);
    expect(resultOf(result, "dues_payments")).toMatchObject({ inserted: 1, skipped: 0 });
  });

  it("refuses an annual-only table's unresolved or archived year without a camp-year mapping in the plan", async () => {
    // Before: with no member_camp_years table no year was refused, so these rows imported annual.
    const { ports, written } = fakePorts({
      meetings: [
        { id: "m1", year: 2072 },
        { id: "m2", year: 2073 },
        { id: "m3", year: 2074 },
      ],
    });
    const result = await runMigration(plan([table("meetings")]), "org-1", ports);

    expect(written.meetings?.map((r) => [r.year, r.event_id])).toEqual([[2072, null]]);
    expect(resultOf(result, "meetings")?.warnings).toEqual([
      "meetings for 2073 were not imported (1 row(s)): its camp year has no usable event (its mapping names no event).",
      "meetings for 2074 were not imported (1 row(s)): its event Burn 2074 is archived and read-only.",
    ]);
  });

  it.each<[string, TableMapping["columns"][number]]>([
    ["a renamed source column", { kind: "rename", sourceColumn: "camp_year", targetColumn: "year" }],
    ["a constant", { kind: "constant", targetColumn: "year", value: "2072" }],
  ])("attributes a row on the year the plan maps from %s", async (_label, yearColumn) => {
    // Before: attribution read the source `year` column, absent here, so the row was written annual.
    const mapping: TableMapping = {
      ...table("shifts"),
      columns: [{ kind: "org_id", targetColumn: "org_id" }, yearColumn],
    };
    const { ports, written } = fakePorts({ shifts: [{ id: "s1", camp_year: 2072 }] });
    await runMigration(plan([mapping]), "org-1", ports);

    expect(written.shifts?.map((r) => [Number(r.year), r.event_id])).toEqual([[2072, "event-2072"]]);
  });

  it("refuses a year mapping the camp-year lookup cannot follow", async () => {
    const mapping: TableMapping = {
      ...table("shifts"),
      columns: [
        { kind: "org_id", targetColumn: "org_id" },
        { kind: "value_map", sourceColumn: "season", targetColumn: "year", map: { burn: "2072" } },
      ],
    };
    const { ports, written } = fakePorts({ shifts: [{ id: "s1", season: "burn" }] });
    const result = await runMigration(plan([mapping]), "org-1", ports);

    expect(written.shifts).toBeUndefined();
    expect(resultOf(result, "shifts")).toMatchObject({ status: "error" });
    expect(resultOf(result, "shifts")?.error).toMatch(/shifts\.year is mapped with value_map/);
  });

  it("warns for dues lines the write drops because their tier's event was archived", async () => {
    // Before: no year names a dues line's event, so the dropped lines left no warning.
    const { ports, written } = fakePorts(
      { dues_payments: [{ id: "p1", year: 2072, fee_tier_id: "tier-a" }] },
      new Map([["tier-a", "event-of-tier-a"]]),
      ["event-of-tier-a"],
    );
    const result = await runMigration(
      plan([table("dues_payments", [{ kind: "copy", sourceColumn: "fee_tier_id", targetColumn: "fee_tier_id" }])]),
      "org-1",
      ports,
    );

    expect(written.dues_payments ?? []).toEqual([]);
    expect(resultOf(result, "dues_payments")?.warnings).toEqual([
      "dues_payments were not imported (1 row(s)): their event is archived and read-only.",
    ]);
  });

  it("drops a dues line whose tier's archived event is another year's (thread 4544397645)", async () => {
    // 2071 has no camp-year mapping, so its lines are annual by year; the tier belongs to an archived event.
    const { ports, written } = fakePorts(
      {
        dues_payments: [
          { id: "p1", year: 2071, fee_tier_id: "tier-old" },
          { id: "p2", year: 2072, fee_tier_id: null },
        ],
      },
      new Map([["tier-old", "event-archived"]]),
      ["event-archived"],
    );
    const result = await runMigration(
      plan([table("dues_payments", [{ kind: "copy", sourceColumn: "fee_tier_id", targetColumn: "fee_tier_id" }])]),
      "org-1",
      ports,
    );
    expect(written.dues_payments).toHaveLength(1);
    expect(resultOf(result, "dues_payments")?.warnings).toEqual([
      "dues_payments were not imported (1 row(s)): their event is archived and read-only.",
    ]);
  });

  it("drops a fan-out dues line whose tier is missing and still finishes its parent (thread 4544397679)", async () => {
    const { ports, written } = fakePorts({
      profiles: [{ id: "src-1", auth_user_id: "m1", email: "a@x", fee_tier_id: "tier-gone", year_joined: 2072 }],
    });
    const profiles: TableMapping = {
      sourceTable: "profiles",
      targetTable: "profiles",
      enabled: true,
      idStrategy: { kind: "source_column", column: "auth_user_id" },
      columns: [{ kind: "org_id", targetColumn: "org_id" }],
      fkRemaps: [],
      fanouts: [
        {
          sourceColumn: "fee_tier_id",
          targetTable: "dues_payments",
          whenNull: "skip",
          parentUserIdColumn: "user_id",
          yearColumn: "year",
          yearFrom: "year_joined_or_created_at",
          columns: [
            { kind: "org_id", targetColumn: "org_id" },
            { kind: "copy", sourceColumn: "fee_tier_id", targetColumn: "fee_tier_id" },
          ],
        },
      ],
    };
    const result = await runMigration(plan([profiles]), "org-1", ports);
    expect(written.dues_payments ?? []).toEqual([]);
    expect(resultOf(result, "profiles")).toMatchObject({ status: "done" });
  });

  describe("names the rows skipped for an unresolved foreign key (thread 4545096148)", () => {
    const memberFk = {
      sourceColumn: "member_id",
      targetColumn: "user_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "skip_row",
    } as const;
    const withMemberFk = (mapping: TableMapping): TableMapping => ({ ...mapping, fkRemaps: [memberFk] });

    it("names each dues line dropped for an unresolved member, by year", async () => {
      const { ports, written } = fakePorts({
        dues_payments: [
          { id: "p1", year: 2072, member_id: "m-gone" },
          { id: "p2", year: 2071, member_id: null },
        ],
      });
      const result = await runMigration(plan([withMemberFk(table("dues_payments"))]), "org-1", ports);
      expect(written.dues_payments ?? []).toEqual([]);
      expect(resultOf(result, "dues_payments")).toMatchObject({
        status: "done",
        skipped: 2,
      });
      expect(resultOf(result, "dues_payments")?.warnings).toEqual([
        "1 dues_payments row(s) for 2071 were not imported because member_id did not resolve (source p2). Import them, or remove them from the source, before the year is finalized.",
        "1 dues_payments row(s) for 2072 were not imported because member_id did not resolve (source p1). Import them, or remove them from the source, before the year is finalized.",
      ]);
    });

    it("names a camp-year row dropped before the participation writer", async () => {
      const { ports } = fakePorts({ member_camp_years: [{ id: "y1", year: 2072, member_id: "m-gone" }] });
      let sent = -1;
      ports.writeCampYearRows = async (rows) => {
        sent = rows.length;
        return { insertedIds: [], refused: 0, warnings: [] };
      };
      const result = await runMigration(plan([withMemberFk(table("member_camp_years"))]), "org-1", ports);
      expect(sent).toBe(0);
      expect(resultOf(result, "member_camp_years")).toMatchObject({ status: "done" });
      expect(resultOf(result, "member_camp_years")?.warnings?.[0]).toContain(
        "1 member_camp_years row(s) for 2072 were not imported because member_id did not resolve (source y1)",
      );
    });

    it("does not name a row an earlier run already imported", async () => {
      const { ports } = fakePorts({ dues_payments: [{ id: "p1", year: 2072, member_id: "m-gone" }] });
      ports.loadLookup = async (key) => new Map(key === "dues_payments" ? [["p1", "t1"]] : []);
      const result = await runMigration(plan([withMemberFk(table("dues_payments"))]), "org-1", ports);
      expect(resultOf(result, "dues_payments")).toMatchObject({ status: "done", skipped: 1 });
      expect(resultOf(result, "dues_payments")?.warnings).toBeUndefined();
    });

    it("names a fan-out row under its own table when its parent did not import", async () => {
      const { ports, written } = fakePorts({
        profiles: [{ id: "src-1", auth_user_id: null, email: "", fee_tier_id: "tier-a", year_joined: 2072 }],
      });
      const profiles: TableMapping = {
        sourceTable: "profiles",
        targetTable: "profiles",
        enabled: true,
        idStrategy: { kind: "source_column", column: "auth_user_id" },
        columns: [{ kind: "org_id", targetColumn: "org_id" }],
        fkRemaps: [],
        fanouts: [
          {
            sourceColumn: "fee_tier_id",
            targetTable: "dues_payments",
            whenNull: "skip",
            parentUserIdColumn: "user_id",
            yearColumn: "year",
            yearFrom: "year_joined_or_created_at",
            columns: [{ kind: "org_id", targetColumn: "org_id" }],
          },
        ],
      };
      const result = await runMigration(plan([profiles]), "org-1", ports);
      expect(written.profiles ?? []).toEqual([]);
      expect(written.dues_payments ?? []).toEqual([]);
      expect(resultOf(result, "profiles")).toMatchObject({ status: "done" });
      expect(resultOf(result, "profiles")?.warnings).toContain(
        "1 dues_payments row(s) for 2072 were not imported because its profiles parent did not import (source src-1). Import them, or remove them from the source, before the year is finalized.",
      );
    });
  });

  it("checks the tier a plan names through the feeTierId alias, as Drizzle inserts it (thread 4545096230)", async () => {
    const { ports, written } = fakePorts(
      {
        dues_payments: [
          { id: "p1", year: 2072, tier: "tier-a" },
          { id: "p2", year: 2072, tier: "tier-gone" },
        ],
      },
      new Map([["tier-a", "event-of-tier-a"]]),
    );
    const result = await runMigration(
      plan([table("dues_payments", [{ kind: "copy", sourceColumn: "tier", targetColumn: "feeTierId" }])]),
      "org-1",
      ports,
    );
    // The alias is folded onto fee_tier_id: the known tier's line takes its event, the unknown one is refused.
    expect(written.dues_payments?.map((r) => [r.fee_tier_id, r.event_id, "feeTierId" in r])).toEqual([
      ["tier-a", "event-of-tier-a", false],
    ]);
    expect(resultOf(result, "dues_payments")).toMatchObject({ skipped: 1 });
  });

  it("rechecks an annual-only row's year event at write time though it stores event_id NULL", async () => {
    // Before: the annual-only decision dropped the year's event, so an event archived after the
    // lookup still took the meeting.
    const { ports, written } = fakePorts({ meetings: [{ id: "r1", year: 2072 }] }, new Map(), ["event-2072"]);
    const result = await runMigration(plan([table("meetings")]), "org-1", ports);

    expect(written.meetings ?? []).toEqual([]);
    expect(resultOf(result, "meetings")?.warnings).toEqual([
      "meetings for 2072 were not imported (1 row(s)): its event 2072 is archived and read-only.",
    ]);
  });

  it("attributes a value-mapped year by the year that still auto-copies onto the target", async () => {
    // A value_map reads `year` without consuming it, so the runner auto-copies the year onto the row.
    const shifts: TableMapping = {
      ...table("shifts"),
      columns: [
        { kind: "org_id", targetColumn: "org_id" },
        { kind: "value_map", sourceColumn: "year", targetColumn: "notes", map: { "2072": "burn" } },
      ],
    };
    const { ports, written } = fakePorts({ shifts: [{ id: "s1", year: 2072 }] });
    await runMigration(plan([shifts]), "org-1", ports);

    expect(written.shifts?.map((r) => [r.year, r.notes, r.event_id])).toEqual([[2072, "burn", "event-2072"]]);
  });

  it("writes a fan-out onto an event-owned table through the event-checked writer, on its year", async () => {
    const unchecked: string[] = [];
    const { ports, written } = fakePorts({
      profiles: [
        { id: "src-1", auth_user_id: "m1", email: "a@x", note: "x", year_joined: 2072 },
        { id: "src-2", auth_user_id: "m2", email: "b@x", note: "y", year_joined: 2071 },
      ],
    });
    const writeRows = ports.writeRows;
    ports.writeRows = async (name, rows, idMap) => {
      unchecked.push(name);
      return writeRows(name, rows, idMap);
    };
    const profiles: TableMapping = {
      sourceTable: "profiles",
      targetTable: "profiles",
      enabled: true,
      idStrategy: { kind: "source_column", column: "auth_user_id" },
      columns: [
        { kind: "org_id", targetColumn: "org_id" },
        { kind: "copy", sourceColumn: "email", targetColumn: "email" },
      ],
      fkRemaps: [],
      fanouts: [
        {
          sourceColumn: "note",
          targetTable: "applications",
          whenNull: "skip",
          parentUserIdColumn: "user_id",
          yearColumn: "year",
          yearFrom: "year_joined_or_created_at",
          columns: [{ kind: "org_id", targetColumn: "org_id" }],
        },
      ],
    };
    const result = await runMigration(plan([profiles]), "org-1", ports);

    expect(resultOf(result, "profiles")?.status).toBe("done");
    expect(unchecked).toEqual(["profiles"]);
    expect(written.applications?.map((r) => [r.user_id, r.year, r.event_id])).toEqual([
      ["m1", 2072, "event-2072"],
      ["m2", 2071, null],
    ]);
  });
});
