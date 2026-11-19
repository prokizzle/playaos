// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { MappingPlan, TableMapping } from "./migration-mapping-types";
import type { SourceRow } from "./migration-runner";
import { importedYearPending, PENDING_SAMPLE, type PendingContext } from "./migration-year-pending";

const table = (over: Partial<TableMapping> & Pick<TableMapping, "sourceTable" | "targetTable">): TableMapping => ({
  enabled: true,
  idStrategy: { kind: "auto" },
  columns: [{ kind: "org_id", targetColumn: "org_id" }],
  fkRemaps: [],
  ...over,
});

const plan = (tables: TableMapping[]): MappingPlan => ({
  version: 1,
  sourceProfile: "wafw",
  unmappedSourcePolicy: "warn",
  tables,
});

/** The target state pending reads for group C children: each parent's event, and the archived events. */
interface TargetState {
  parentEvents: Record<string, string | null>;
  archived: Set<string>;
}

function ports(
  sources: Record<string, SourceRow[]>,
  maps: Record<string, string[]>,
  target: TargetState = { parentEvents: {}, archived: new Set() },
) {
  const reads: string[] = [];
  return {
    reads,
    loadParentEvents: async (_table: string, ids: readonly string[]) =>
      new Map(ids.filter((id) => id in target.parentEvents).map((id) => [id, target.parentEvents[id] ?? null])),
    loadArchivedEvents: async (ids: readonly string[]) => new Set(ids.filter((id) => target.archived.has(id))),
    readSource: async (t: string) => {
      reads.push(t);
      return sources[t] ?? [];
    },
    loadLookup: async (key: string) => new Map((maps[key] ?? []).map((id) => [id, `target-${id}`])),
  };
}

type Ports = Parameters<typeof importedYearPending>[1];

/** Every plan table exists in the source and nothing is attributed, unless the test says otherwise. */
const pendingOf = (year: number, p: Ports, mapping: MappingPlan, context: Partial<PendingContext> = {}) =>
  importedYearPending(
    year,
    p,
    {
      sourceTables: context.sourceTables ?? new Set(mapping.tables.map((t) => t.sourceTable)),
      attributions: context.attributions ?? new Map(),
      requirements: context.requirements ?? [],
    },
    mapping,
  );

describe("importedYearPending", () => {
  it("lists the year's source rows with no id-map entry, and only that year's", async () => {
    const p = ports(
      {
        shifts: [
          { id: "s1", year: 2024 },
          { id: "s2", year: 2024 },
          { id: "s3", year: 2025 },
        ],
      },
      { shifts: ["s1"] },
    );
    const result = await pendingOf(2024, p, plan([table({ sourceTable: "shifts", targetTable: "shifts" })]));
    expect(result.total).toBe(1);
    expect(result.pending).toEqual([
      { sourceTable: "shifts", targetTable: "shifts", via: "main", scope: "year", count: 1, sampleIds: ["s2"] },
    ]);
  });

  it("is complete when every row of the year is mapped", async () => {
    const p = ports({ shifts: [{ id: "s1", year: 2024 }] }, { shifts: ["s1"] });
    const result = await pendingOf(2024, p, plan([table({ sourceTable: "shifts", targetTable: "shifts" })]));
    expect(result).toMatchObject({ total: 0, pending: [] });
  });

  it("ignores disabled tables", async () => {
    const p = ports({ shifts: [{ id: "s1", year: 2024 }] }, {});
    const result = await pendingOf(
      2024,
      p,
      plan([table({ sourceTable: "shifts", targetTable: "shifts", enabled: false })]),
    );
    expect(result.total).toBe(0);
  });

  // 22, round five: a year's rows reference account-global rows, so a missing one blocks every year.
  describe("a row with no year (account-global)", () => {
    const profiles = table({ sourceTable: "profiles", targetTable: "profiles" });

    it("blocks two different years while unmapped, and neither once it is mapped", async () => {
      const unmapped = ports({ profiles: [{ id: "m1" }] }, {});
      for (const year of [2024, 2025]) {
        const result = await pendingOf(year, unmapped, plan([profiles]));
        expect(result).toMatchObject({ yearCount: 0, orgCount: 1, total: 1 });
        expect(result.pending).toEqual([
          { sourceTable: "profiles", targetTable: "profiles", via: "main", scope: "org", count: 1, sampleIds: ["m1"] },
        ]);
      }
      const mapped = ports({ profiles: [{ id: "m1" }] }, { profiles: ["m1"] });
      for (const year of [2024, 2025]) expect((await pendingOf(year, mapped, plan([profiles]))).total).toBe(0);
    });

    it("counts a child whose parent remap is null org-wide (an email log with no broadcast)", async () => {
      const logs = table({
        sourceTable: "email_logs",
        targetTable: "email_logs",
        fkRemaps: [
          {
            sourceColumn: "broadcast_id",
            targetColumn: "broadcast_id",
            resolveVia: "table_id",
            mapKey: "email_broadcasts",
            onUnresolved: "set_null",
          },
        ],
      });
      const broadcasts = table({ sourceTable: "email_broadcasts", targetTable: "email_broadcasts" });
      const p = ports(
        {
          email_broadcasts: [{ id: "e1", year: 2024 }],
          email_logs: [
            { id: "l1", broadcast_id: "e1" },
            { id: "l2", broadcast_id: null },
          ],
        },
        { email_broadcasts: ["e1"] },
      );
      const in2025 = await pendingOf(2025, p, plan([broadcasts, logs]));
      expect(in2025.pending).toEqual([expect.objectContaining({ scope: "org", sampleIds: ["l2"] })]);
      const in2024 = await pendingOf(2024, p, plan([broadcasts, logs]));
      expect(in2024).toMatchObject({ yearCount: 1, orgCount: 1 });
    });
  });

  it("uses the mapping's id-map key", async () => {
    const p = ports({ shifts: [{ id: "s1", year: 2024 }] }, { "custom-key": ["s1"] });
    const result = await pendingOf(
      2024,
      p,
      plan([table({ sourceTable: "shifts", targetTable: "shifts", idMapKey: "custom-key" })]),
    );
    expect(result.total).toBe(0);
  });

  it("counts a row only against the mapping that writes it when two split one source table", async () => {
    const rows: SourceRow[] = [
      { id: "a1", year: 2024, status: "approved", shelter_id: "sh-1" },
      { id: "r1", year: 2024, status: "pending", shelter_id: null, requested_payer_user_id: "m2" },
    ];
    const p = ports({ shelter_members: rows }, {});
    const result = await pendingOf(
      2024,
      p,
      plan([
        table({
          sourceTable: "shelter_members",
          targetTable: "shelter_assignments",
          rowTransform: "wafw_shelter_assignment",
        }),
        table({
          sourceTable: "shelter_members",
          targetTable: "shelter_payer_requests",
          rowTransform: "wafw_shelter_payer_request",
        }),
      ]),
    );
    expect(result.pending.map((t) => [t.targetTable, t.sampleIds])).toEqual([
      ["shelter_assignments", ["a1"]],
      ["shelter_payer_requests", ["r1"]],
    ]);
  });

  it("counts every pending row but lists only a sample, sorted", async () => {
    const rows = Array.from({ length: PENDING_SAMPLE + 5 }, (_, i) => ({
      id: `s${String(i).padStart(3, "0")}`,
      year: 2024,
    }));
    const p = ports({ shifts: rows.reverse() }, {});
    const result = await pendingOf(2024, p, plan([table({ sourceTable: "shifts", targetTable: "shifts" })]));
    expect(result.pending[0]?.count).toBe(PENDING_SAMPLE + 5);
    expect(result.pending[0]?.sampleIds).toHaveLength(PENDING_SAMPLE);
    expect(result.pending[0]?.sampleIds[0]).toBe("s000");
  });

  it("lists mapped ids gone from the source for information, without blocking", async () => {
    const p = ports({ shifts: [{ id: "s1", year: 2024 }] }, { shifts: ["s1", "gone"] });
    const result = await pendingOf(2024, p, plan([table({ sourceTable: "shifts", targetTable: "shifts" })]));
    expect(result.total).toBe(0);
    expect(result.vanished).toEqual([{ sourceTable: "shifts", targetTable: "shifts", count: 1 }]);
  });

  // Copilot 4550242174: a fan-out row's year is the one buildFanoutRow writes (year_joined), not its
  // parent's; a profile writes no year of its own.
  it("checks a fan-out under its own key, in the year it writes", async () => {
    const p = ports(
      {
        members: [
          { id: "m1", year: 2024, application_answers: "x" },
          { id: "m2", year: 2024, application_answers: null },
          { id: "m3", year: 2024, year_joined: 2025, application_answers: "y" },
        ],
      },
      { members: ["m1", "m2", "m3"], "fanout:applications": ["m1"] },
    );
    const members = table({
      sourceTable: "members",
      targetTable: "profiles",
      fanouts: [
        {
          targetTable: "applications",
          sourceColumn: "application_answers",
          whenNull: "skip",
          parentUserIdColumn: "user_id",
          yearColumn: "year",
          yearFrom: "year_joined_or_created_at",
          columns: [],
        },
      ],
    });
    const result = await pendingOf(2025, p, plan([members]));
    expect(result.pending).toEqual([
      {
        sourceTable: "members",
        targetTable: "profiles",
        via: "applications",
        scope: "year",
        count: 1,
        sampleIds: ["m3"],
      },
    ]);
    expect((await pendingOf(2024, p, plan([members]))).total).toBe(0);
  });

  // Copilot 4550242174: the parent writes 2024 and the fan-out 2025, so the fan-out row is pending in
  // both until it imports.
  it("counts a fan-out in its own written year and in its parent's", async () => {
    const shifts = table({
      sourceTable: "shifts",
      targetTable: "shifts",
      fanouts: [
        {
          targetTable: "applications",
          sourceColumn: "answers",
          whenNull: "skip",
          parentUserIdColumn: "user_id",
          yearColumn: "year",
          yearFrom: "year_joined_or_created_at",
          columns: [],
        },
      ],
    });
    const sources = { shifts: [{ id: "s1", year: 2024, year_joined: 2025, answers: "x" }] };
    const unmapped = ports(sources, { shifts: ["s1"] });
    for (const year of [2024, 2025])
      expect((await pendingOf(year, unmapped, plan([shifts]))).pending).toEqual([
        expect.objectContaining({ via: "applications", scope: "year", sampleIds: ["s1"] }),
      ]);
    expect((await pendingOf(2026, unmapped, plan([shifts]))).total).toBe(0);
    const mapped = ports(sources, { shifts: ["s1"], "fanout:applications": ["s1"] });
    for (const year of [2024, 2025]) expect((await pendingOf(year, mapped, plan([shifts]))).total).toBe(0);
  });

  it("counts a fan-out whose parent has no year in the year it writes, not org-wide", async () => {
    const members = table({
      sourceTable: "members",
      targetTable: "profiles",
      fanouts: [
        {
          targetTable: "applications",
          sourceColumn: "application_answers",
          whenNull: "skip",
          parentUserIdColumn: "user_id",
          yearColumn: "year",
          yearFrom: "year_joined_or_created_at",
          columns: [],
        },
      ],
    });
    const p = ports({ members: [{ id: "m1", year_joined: 2024, application_answers: "x" }] }, { members: ["m1"] });
    const result = await pendingOf(2024, p, plan([members]));
    expect(result.pending).toEqual([expect.objectContaining({ via: "applications", scope: "year", count: 1 })]);
    expect((await pendingOf(2025, p, plan([members]))).total).toBe(0);
  });

  // Copilot 4547546186: a shift signup carries shift_id, not year.
  it("counts a child row with no year against its parent's year through a table_id remap", async () => {
    const p = ports(
      {
        shifts: [
          { id: "s1", year: 2024 },
          { id: "s2", year: 2025 },
        ],
        shift_signups: [
          { id: "u1", shift_id: "s1" },
          { id: "u2", shift_id: "s1" },
          { id: "u3", shift_id: "s2" },
          { id: "u4", shift_id: "gone" },
        ],
      },
      { shifts: ["s1", "s2"], shift_signups: ["u1"] },
    );
    const result = await pendingOf(
      2024,
      p,
      plan([
        table({ sourceTable: "shifts", targetTable: "shifts" }),
        table({
          sourceTable: "shift_signups",
          targetTable: "shift_signups",
          fkRemaps: [
            {
              sourceColumn: "shift_id",
              targetColumn: "shift_id",
              resolveVia: "table_id",
              mapKey: "shifts",
              onUnresolved: "skip_row",
            },
          ],
        }),
      ]),
    );
    // u4's shift is not in the source, so it has no year and blocks every year.
    expect(result.pending).toEqual([
      {
        sourceTable: "shift_signups",
        targetTable: "shift_signups",
        via: "main",
        scope: "year",
        count: 1,
        sampleIds: ["u2"],
      },
      {
        sourceTable: "shift_signups",
        targetTable: "shift_signups",
        via: "main",
        scope: "org",
        count: 1,
        sampleIds: ["u4"],
      },
    ]);
    expect(p.reads).toEqual(["shifts", "shift_signups"]);
  });

  // Copilot (080758b): booking links carry no year, so an interview booking's year is its application's.
  it("skips a parent with no year and takes the next remap's", async () => {
    const remap = (sourceColumn: string, mapKey: string) => ({
      sourceColumn,
      targetColumn: sourceColumn,
      resolveVia: "table_id" as const,
      mapKey,
      onUnresolved: "skip_row" as const,
    });
    const p = ports(
      {
        booking_links: [{ id: "l1" }],
        applications: [{ id: "a1", year: 2024 }],
        interview_bookings: [{ id: "b1", booking_link_id: "l1", application_id: "a1" }],
      },
      { booking_links: ["l1"], applications: ["a1"] },
    );
    const result = await pendingOf(
      2024,
      p,
      plan([
        table({ sourceTable: "booking_links", targetTable: "booking_links" }),
        table({ sourceTable: "applications", targetTable: "applications" }),
        table({
          sourceTable: "interview_bookings",
          targetTable: "interview_bookings",
          fkRemaps: [remap("booking_link_id", "booking_links"), remap("application_id", "applications")],
        }),
      ]),
    );
    expect(result.pending).toEqual([
      {
        sourceTable: "interview_bookings",
        targetTable: "interview_bookings",
        via: "main",
        scope: "year",
        count: 1,
        sampleIds: ["b1"],
      },
    ]);
  });

  // Copilot (c88c97958): the default applications mapping must not shadow a recorded variant whose
  // year column is renamed.
  it("takes a parent's year from any of its mappings, default or recorded", async () => {
    const applications = table({ sourceTable: "applications", targetTable: "applications" });
    const seasonal = table({
      sourceTable: "applications",
      targetTable: "applications",
      columns: [{ kind: "rename", sourceColumn: "season", targetColumn: "year" }],
    });
    const bookings = table({
      sourceTable: "interview_bookings",
      targetTable: "interview_bookings",
      fkRemaps: [
        {
          sourceColumn: "application_id",
          targetColumn: "application_id",
          resolveVia: "table_id",
          mapKey: "applications",
          onUnresolved: "skip_row",
        },
      ],
    });
    const p = ports(
      {
        applications: [{ id: "a1", season: 2024 }, { id: "a2" }],
        interview_bookings: [
          { id: "b1", application_id: "a1" },
          { id: "b2", application_id: "a2" },
        ],
      },
      { applications: ["a1", "a2"] },
    );
    const result = await pendingOf(2024, p, plan([applications, bookings]), { requirements: [seasonal] });
    expect(result.pending).toEqual([
      expect.objectContaining({ sourceTable: "interview_bookings", scope: "year", sampleIds: ["b1"] }),
      // a2 resolves no year under either mapping: the booking blocks every year, never drops out.
      expect.objectContaining({ sourceTable: "interview_bookings", scope: "org", sampleIds: ["b2"] }),
    ]);
  });

  // Copilot round eight: the default mapping reads year (2024) and a recorded one reads season (2025);
  // the booking under that application is pending in both years, not only the default's.
  it("counts a child in every year its parent's mappings resolve, until it is mapped", async () => {
    const applications = table({ sourceTable: "applications", targetTable: "applications" });
    const seasonal = table({
      sourceTable: "applications",
      targetTable: "applications",
      columns: [{ kind: "rename", sourceColumn: "season", targetColumn: "year" }],
    });
    const bookings = table({
      sourceTable: "interview_bookings",
      targetTable: "interview_bookings",
      fkRemaps: [
        {
          sourceColumn: "application_id",
          targetColumn: "application_id",
          resolveVia: "table_id",
          mapKey: "applications",
          onUnresolved: "skip_row",
        },
      ],
    });
    const sources = {
      applications: [{ id: "a1", year: 2024, season: 2025 }],
      interview_bookings: [{ id: "b1", application_id: "a1" }],
    };
    const context = { requirements: [seasonal] };
    const tables = plan([applications, bookings]);

    const unmapped = ports(sources, { applications: ["a1"] });
    for (const year of [2024, 2025]) {
      const result = await pendingOf(year, unmapped, tables, context);
      expect(result.pending).toEqual([
        expect.objectContaining({ sourceTable: "interview_bookings", scope: "year", sampleIds: ["b1"] }),
      ]);
    }
    await expect(pendingOf(2026, unmapped, tables, context)).resolves.toMatchObject({ total: 0 });

    const mapped = ports(sources, { applications: ["a1"], interview_bookings: ["b1"] });
    for (const year of [2024, 2025])
      await expect(pendingOf(year, mapped, tables, context)).resolves.toMatchObject({ total: 0 });
  });

  it("resolves a remap cycle to no year, org-wide, instead of recursing", async () => {
    const remap = (mapKey: string) => ({
      sourceColumn: "other_id",
      targetColumn: "other_id",
      resolveVia: "table_id" as const,
      mapKey,
      onUnresolved: "set_null" as const,
    });
    const p = ports({ a: [{ id: "a1", other_id: "b1" }], b: [{ id: "b1", other_id: "a1" }] }, {});
    const result = await pendingOf(
      2024,
      p,
      plan([
        table({ sourceTable: "a", targetTable: "shifts", fkRemaps: [remap("b")] }),
        table({ sourceTable: "b", targetTable: "important_dates", fkRemaps: [remap("a")] }),
      ]),
    );
    expect(result).toMatchObject({ yearCount: 0, orgCount: 2 });
  });

  it("reads each source table once", async () => {
    const p = ports({ shifts: [] }, {});
    await pendingOf(
      2024,
      p,
      plan([
        table({ sourceTable: "shifts", targetTable: "shifts" }),
        table({ sourceTable: "shifts", targetTable: "important_dates" }),
      ]),
    );
    expect(p.reads).toEqual(["shifts"]);
  });

  // Copilot 4548142934: a table the source does not have is not read, so its 404 cannot fail the list.
  it("skips a table the source does not expose", async () => {
    const p = ports({ shifts: [{ id: "s1", year: 2024 }] }, {});
    const result = await pendingOf(
      2024,
      p,
      plan([
        table({ sourceTable: "shifts", targetTable: "shifts" }),
        table({ sourceTable: "kitchen_inventory", targetTable: "important_dates" }),
      ]),
      { sourceTables: new Set(["shifts"]) },
    );
    expect(p.reads).toEqual(["shifts"]);
    expect(result.total).toBe(1);
  });

  // Copilot round seven: a value map onto year imports for a non-event target, so finalize must read
  // the same year instead of throwing.
  it("reads a value-mapped year the way the runner writes it", async () => {
    const mapping = table({
      sourceTable: "fee_assignments",
      targetTable: "fee_assignments",
      columns: [{ kind: "value_map", sourceColumn: "season", targetColumn: "year", map: { next: "2025" } }],
    });
    const p = ports({ fee_assignments: [{ id: "f1", season: "next" }] }, {});
    await expect(pendingOf(2025, p, plan([mapping]))).resolves.toMatchObject({ yearCount: 1, orgCount: 0 });
  });

  it("counts a recorded requirement with no single year org-wide, with a reason, instead of throwing", async () => {
    const twice = table({
      sourceTable: "fee_assignments",
      targetTable: "fee_assignments",
      columns: [
        { kind: "copy", sourceColumn: "season", targetColumn: "year" },
        { kind: "constant", targetColumn: "year", value: "2025" },
      ],
    });
    const p = ports({ fee_assignments: [{ id: "f1", season: "2025" }] }, {});
    const result = await pendingOf(2025, p, plan([]), {
      sourceTables: new Set(["fee_assignments"]),
      requirements: [twice],
    });
    expect(result.pending).toEqual([expect.objectContaining({ scope: "org", count: 1, reason: "unresolvable_year" })]);
  });

  // playa-0i3qp.11.141 (pre-existing on main, fixed in #2512): an outcome "in another year" must not
  // hide a row another mapping of its key places in no year. Such a row blocks every year.
  describe("a row one mapping places in no year and another in a year", () => {
    const plain = table({ sourceTable: "fee_assignments", targetTable: "fee_assignments" });
    const seasonal = table({
      sourceTable: "fee_assignments",
      targetTable: "fee_assignments",
      columns: [{ kind: "rename", sourceColumn: "season", targetColumn: "year" }],
    });
    const constant2025 = table({
      sourceTable: "fee_assignments",
      targetTable: "fee_assignments",
      columns: [{ kind: "constant", targetColumn: "year", value: "2025" }],
    });
    const twice = table({
      sourceTable: "fee_assignments",
      targetTable: "fee_assignments",
      columns: [
        { kind: "copy", sourceColumn: "season", targetColumn: "year" },
        { kind: "constant", targetColumn: "year", value: "2025" },
      ],
    });
    // No `year` column: the plain mapping writes none, the seasonal and constant ones write 2025.
    const p = () => ports({ fee_assignments: [{ id: "f1", season: 2025 }] }, {});
    const sourceTables = new Set(["fee_assignments"]);

    it("blocks another year when the plan places it in no year and a recorded variant in 2025", async () => {
      const other = await pendingOf(2024, p(), plan([plain]), { requirements: [seasonal] });
      expect(other).toMatchObject({ yearCount: 0, orgCount: 1, total: 1 });
      expect(other.pending).toEqual([expect.objectContaining({ scope: "org", sampleIds: ["f1"] })]);
      await expect(pendingOf(2025, p(), plan([plain]), { requirements: [seasonal] })).resolves.toMatchObject({
        yearCount: 1,
        total: 1,
      });
    });

    it("blocks another year when the plan places it in 2025 and a recorded variant in no year", async () => {
      const other = await pendingOf(2024, p(), plan([seasonal]), { requirements: [plain] });
      expect(other).toMatchObject({ yearCount: 0, orgCount: 1, total: 1 });
    });

    it("blocks another year when the plan's mapping is unresolvable and a recorded variant places it", async () => {
      const other = await pendingOf(2024, p(), plan([twice]), { sourceTables, requirements: [seasonal] });
      expect(other.pending).toEqual([
        expect.objectContaining({ scope: "org", count: 1, reason: "unresolvable_year", sampleIds: ["f1"] }),
      ]);
    });

    it("counts nowhere else when every mapping places it in another year", async () => {
      const other = await pendingOf(2024, p(), plan([seasonal]), { requirements: [constant2025] });
      expect(other).toMatchObject({ yearCount: 0, orgCount: 0, total: 0, pending: [] });
      await expect(pendingOf(2025, p(), plan([seasonal]), { requirements: [constant2025] })).resolves.toMatchObject({
        yearCount: 1,
        orgCount: 0,
      });
    });
  });

  describe("a year-less table the operator attributes (pending payer requests)", () => {
    const payerRequests = table({
      sourceTable: "shelter_assignments",
      targetTable: "shelter_payer_requests",
      idMapKey: "shelter_assignments:payer_requests",
      rowTransform: "wafw_shelter_payer_request",
    });
    const request = (id: string) => ({ id, status: "pending", shelter_id: null, requested_payer_user_id: "m2" });
    const sources = { shelter_assignments: [request("r1"), request("r2")] };

    // Copilot 4548142833: the rows have no year column and no parent, so only the recorded attribution
    // places them in a year.
    it("counts unmapped rows in the year the import recorded for the table", async () => {
      const p = ports(sources, { "shelter_assignments:payer_requests": ["r1"] });
      const attributions = new Map([["shelter_assignments:payer_requests", new Set([2024])]]);
      const in2024 = await pendingOf(2024, p, plan([payerRequests]), { attributions });
      const in2025 = await pendingOf(2025, p, plan([payerRequests]), { attributions });
      expect(in2024.pending).toEqual([
        {
          sourceTable: "shelter_assignments",
          targetTable: "shelter_payer_requests",
          via: "main",
          scope: "year",
          count: 1,
          sampleIds: ["r2"],
        },
      ]);
      expect(in2025.total).toBe(0);
    });

    // Copilot round six: the default mapping and a recorded variant resolve the same source rows
    // under one id-map key, so each unmapped request is one pending row, not one per mapping.
    it("counts an unmapped request once when the default mapping and a recorded variant both resolve it", async () => {
      const variant = {
        ...payerRequests,
        columns: [{ kind: "constant" as const, targetColumn: "year", value: "2024" }],
      };
      const p = ports({ shelter_assignments: [request("r1")] }, {});
      const attributions = new Map([["shelter_assignments:payer_requests", new Set([2024])]]);
      const inYear = await pendingOf(2024, p, plan([payerRequests]), { attributions, requirements: [variant] });
      const orgWide = await pendingOf(2024, p, plan([payerRequests]), { requirements: [variant] });
      expect(inYear).toMatchObject({ yearCount: 1, orgCount: 0, total: 1 });
      expect(inYear.pending).toEqual([expect.objectContaining({ scope: "year", count: 1, sampleIds: ["r1"] })]);
      expect(orgWide).toMatchObject({ yearCount: 0, orgCount: 1, total: 1 });
    });

    it("blocks every year, with a reason, when the import recorded no camp year for the table", async () => {
      const p = ports(sources, {});
      const result = await pendingOf(2025, p, plan([payerRequests]));
      expect(result.pending).toEqual([
        expect.objectContaining({ scope: "org", count: 2, sampleIds: ["r1", "r2"], reason: "no_year_attribution" }),
      ]);
    });

    it("is complete when every row is mapped, attributed or not", async () => {
      const p = ports(sources, { "shelter_assignments:payer_requests": ["r1", "r2"] });
      expect((await pendingOf(2024, p, plan([payerRequests]))).total).toBe(0);
    });
  });

  // Copilot 4548492451: the container drops `year` (ADR-103), so the import writes no year and the
  // bin blocks every year (its source year included) until it imports.
  it("counts an unmapped pack bin org-wide because the container writes no year", async () => {
    const bins = table({
      sourceTable: "pack_bins",
      targetTable: "containers",
      columns: [{ kind: "drop", sourceColumn: "year", reason: "ADR-103 account-global containers" }],
    });
    const p = ports({ pack_bins: [{ id: "b1", year: 2024 }] }, {});
    for (const year of [2024, 2025])
      expect((await pendingOf(year, p, plan([bins]))).pending).toEqual([
        { sourceTable: "pack_bins", targetTable: "containers", via: "main", scope: "org", count: 1, sampleIds: ["b1"] },
      ]);
  });

  // Copilot 4550242234: a split writing `year` places the row at the year it writes.
  it("counts a row whose year a split writes in that year, not its dropped source year", async () => {
    const fees = table({
      sourceTable: "fee_assignments",
      targetTable: "fee_assignments",
      columns: [
        {
          kind: "split",
          sourceColumn: "memo",
          transform: "split_name_on_first_space",
          targetColumns: ["year", "note"],
        },
        { kind: "drop", sourceColumn: "year" },
      ],
    });
    const p = ports({ fee_assignments: [{ id: "f1", year: 2024, memo: "2025 some notes" }] }, {});
    await expect(pendingOf(2025, p, plan([fees]))).resolves.toMatchObject({ yearCount: 1, orgCount: 0 });
    await expect(pendingOf(2024, p, plan([fees]))).resolves.toMatchObject({ total: 0 });
  });

  describe("the base-dues Givebutter selection", () => {
    const provider = table({
      sourceTable: "givebutter_active_tier",
      targetTable: "givebutter_tier_mappings",
      rowTransform: "wafw_base_dues_provider",
    });
    const sources = {
      givebutter_active_tier: [
        { tier: "base_dues", campaign_id: 1, item_id: 2 },
        { tier: "supporter", campaign_id: 1, item_id: 3 },
      ],
    };
    const attributions = new Map([["givebutter_active_tier", new Set([2025])]]);

    it("counts the base-dues row in the camp year the import recorded for it", async () => {
      const p = ports(sources, {});
      const in2025 = await pendingOf(2025, p, plan([provider]), { attributions });
      expect(in2025.pending).toEqual([expect.objectContaining({ scope: "year", count: 1, sampleIds: ["base_dues"] })]);
      expect((await pendingOf(2024, p, plan([provider]), { attributions })).total).toBe(0);
    });

    it("never counts the excluded provider selections, mapped base dues or not", async () => {
      const p = ports(sources, { givebutter_active_tier: ["base_dues"] });
      for (const year of [2024, 2025])
        expect((await pendingOf(year, p, plan([provider]), { attributions })).total).toBe(0);
    });

    it("blocks every year when no camp year was recorded for it", async () => {
      const p = ports(sources, {});
      const result = await pendingOf(2024, p, plan([provider]));
      expect(result.pending).toEqual([
        expect.objectContaining({ scope: "org", sampleIds: ["base_dues"], reason: "no_year_attribution" }),
      ]);
    });
  });

  it("never counts a profile the feed-token transform leaves behind", async () => {
    const tokens = table({
      sourceTable: "profiles",
      targetTable: "profile_calendar_feed_tokens",
      idMapKey: "profiles:calendar_feed_tokens",
      rowTransform: "wafw_calendar_feed_token",
    });
    const token = "0b9f8a3c-4d2e-4f1a-9b8c-7d6e5f4a3b2c";
    const p = ports(
      {
        profiles: [
          { id: "m1", calendar_feed_token: token },
          { id: "m2", calendar_feed_token: null },
          { id: "m3", calendar_feed_token: "not-a-uuid" },
          { id: "m4", calendar_feed_token: token },
        ],
      },
      {},
    );
    const result = await pendingOf(2024, p, plan([tokens]));
    expect(result.pending).toEqual([expect.objectContaining({ scope: "org", sampleIds: ["m1"] })]);
  });

  describe("requirements an import recorded (Copilot 4548492356)", () => {
    const feeFanout = {
      sourceColumn: "fee_tier_id",
      targetTable: "fee_assignments" as const,
      whenNull: "skip" as const,
      parentUserIdColumn: "user_id",
      yearColumn: "year",
      yearFrom: "year_joined_or_created_at" as const,
      columns: [],
    };
    const members = table({ sourceTable: "members", targetTable: "profiles", fanouts: [feeFanout] });
    // The fan-out writes year_joined (buildFanoutRow); a profile writes no year of its own.
    const sources = { members: [{ id: "m1", fee_tier_id: "t1", year_joined: 2024 }] };

    it("counts a fan-out onto a non-event target such as fee_assignments", async () => {
      const p = ports(sources, { members: ["m1"] });
      const result = await pendingOf(2024, p, plan([members]));
      expect(result.pending).toEqual([
        {
          sourceTable: "members",
          targetTable: "profiles",
          via: "fee_assignments",
          scope: "year",
          count: 1,
          sampleIds: ["m1"],
        },
      ]);
    });

    it("checks a recorded custom fan-out the default plan lacks, though the plan disables nothing", async () => {
      const p = ports(sources, { members: ["m1"] });
      const plainMembers = table({ sourceTable: "members", targetTable: "profiles" });
      const result = await pendingOf(2024, p, plan([plainMembers]), { requirements: [members] });
      expect(result.pending.map((t) => t.via)).toEqual(["fee_assignments"]);
    });

    it("still checks a recorded table the default plan now disables", async () => {
      const shifts = table({ sourceTable: "shifts", targetTable: "shifts" });
      const p = ports({ shifts: [{ id: "s1", year: 2024 }] }, {});
      const result = await pendingOf(2024, p, plan([{ ...shifts, enabled: false }]), { requirements: [shifts] });
      expect(result.total).toBe(1);
    });

    it("counts a row once when a recorded requirement repeats a default-plan table", async () => {
      const shifts = table({ sourceTable: "shifts", targetTable: "shifts" });
      const p = ports({ shifts: [{ id: "s1", year: 2024 }] }, {});
      const result = await pendingOf(2024, p, plan([shifts]), { requirements: [shifts] });
      expect(result.total).toBe(1);
    });
  });
  describe("a group C child under an archived parent event (22, #2512)", () => {
    const shifts = table({ sourceTable: "shifts", targetTable: "shifts" });
    const signups = table({
      sourceTable: "shift_signups",
      targetTable: "shift_signups",
      fkRemaps: [
        {
          sourceColumn: "shift_id",
          targetColumn: "shift_id",
          resolveVia: "table_id",
          mapKey: "shifts",
          onUnresolved: "skip_row",
        },
      ],
    });
    const sources = {
      shifts: [
        { id: "live", year: 2024 },
        { id: "old", year: 2024 },
        { id: "unmapped", year: 2024 },
      ],
      shift_signups: [
        { id: "u1", shift_id: "live" },
        { id: "u2", shift_id: "old" },
        { id: "u3", shift_id: "old" },
        { id: "u4", shift_id: "unmapped" },
      ],
    };
    const maps = { shifts: ["live", "old"] };
    const target = (archived: string[]): TargetState => ({
      parentEvents: { "target-live": "event-live", "target-old": "event-old" },
      archived: new Set(archived),
    });

    it("excludes the children of an archived parent event from pending and lists them", async () => {
      const result = await pendingOf(2024, ports(sources, maps, target(["event-old"])), plan([shifts, signups]));
      // u1's event is live; u4's parent is not imported, so its event cannot be read: both stay pending.
      expect(result.pending).toEqual([
        { sourceTable: "shifts", targetTable: "shifts", via: "main", scope: "year", count: 1, sampleIds: ["unmapped"] },
        {
          sourceTable: "shift_signups",
          targetTable: "shift_signups",
          via: "main",
          scope: "year",
          count: 2,
          sampleIds: ["u1", "u4"],
        },
      ]);
      expect(result.excluded).toEqual([
        {
          sourceTable: "shift_signups",
          targetTable: "shift_signups",
          parent: "shift",
          reason: "parent_event_archived",
          count: 2,
          sampleIds: ["u2", "u3"],
        },
      ]);
      expect(result.total).toBe(3);
    });

    it("recomputes from the current target state: a live event leaves the rows pending", async () => {
      const result = await pendingOf(2024, ports(sources, maps, target([])), plan([shifts, signups]));
      expect(result.excluded).toEqual([]);
      expect(result.total).toBe(5);
    });

    it("keeps a parent outside the org, or one with no event, pending", async () => {
      const state = { parentEvents: { "target-live": null }, archived: new Set(["event-old"]) };
      const result = await pendingOf(2024, ports(sources, maps, state), plan([shifts, signups]));
      expect(result.excluded).toEqual([]);
    });

    it("does not exclude a row another mapping of its key still counts", async () => {
      // A recorded variant reads the shift from another column, which names a live shift.
      const variant = table({
        ...signups,
        fkRemaps: [{ ...signups.fkRemaps[0], sourceColumn: "other_shift_id" } as (typeof signups.fkRemaps)[number]],
      });
      const rows = { ...sources, shift_signups: [{ id: "u2", shift_id: "old", other_shift_id: "live" }] };
      const result = await pendingOf(2024, ports(rows, maps, target(["event-old"])), plan([shifts, signups]), {
        requirements: [variant],
      });
      expect(result.excluded).toEqual([]);
      expect(result.pending.find((t) => t.targetTable === "shift_signups")?.sampleIds).toEqual(["u2"]);
    });

    // playa-0i3qp.11.141: one variant places the row in no year (its shift has none) and another in
    // 2025. The archived child stays pending org-wide; it neither drops out nor is listed as excluded.
    it("keeps an archived child pending when another mapping counts it org-wide", async () => {
      const via = (column: string) =>
        table({
          ...signups,
          fkRemaps: [{ ...signups.fkRemaps[0], sourceColumn: column } as (typeof signups.fkRemaps)[number]],
        });
      const rows = {
        shifts: [...sources.shifts, { id: "undated" }, { id: "later", year: 2025 }],
        shift_signups: [{ id: "u2", shift_id: "old", undated_shift_id: "undated", later_shift_id: "later" }],
      };
      const result = await pendingOf(2024, ports(rows, maps, target(["event-old"])), plan([shifts, signups]), {
        requirements: [via("undated_shift_id"), via("later_shift_id")],
      });
      expect(result.excluded).toEqual([]);
      expect(result.pending.find((t) => t.targetTable === "shift_signups")).toMatchObject({
        scope: "org",
        sampleIds: ["u2"],
      });
    });

    it("fails closed without the parent event lookups", async () => {
      const { loadParentEvents: _p, loadArchivedEvents: _a, ...bare } = ports(sources, maps, target(["event-old"]));
      await expect(pendingOf(2024, bare, plan([shifts, signups]))).rejects.toThrow("parent event lookups");
    });
  });

  // 22 (#2512): a signature's event is its document's, else its application's, else its
  // participation's (`inheritedEvents`). The WAFW plan maps only document_id, so this is a custom plan.
  describe("a signature whose application or participation event is archived", () => {
    const ref = (column: string, mapKey: string) => ({
      sourceColumn: column,
      targetColumn: column,
      resolveVia: "table_id" as const,
      mapKey,
      onUnresolved: "set_null" as const,
    });
    const signatures = table({
      sourceTable: "document_signatures",
      targetTable: "document_signatures",
      fkRemaps: [
        ref("document_id", "documents"),
        ref("application_id", "applications"),
        ref("participation_id", "event_participations"),
      ],
    });
    const sources = {
      document_signatures: [
        { id: "g1", document_id: "d1", application_id: "a-old" },
        { id: "g2", document_id: "d1", participation_id: "p-old" },
        { id: "g3", document_id: "d1", application_id: "a-live" },
        { id: "g4", document_id: "d1", application_id: "a-unmapped" },
        // Its document is not imported, but its application's event is archived: final either way.
        { id: "g5", document_id: "d-unmapped", application_id: "a-old" },
      ],
    };
    const maps = { documents: ["d1"], applications: ["a-old", "a-live"], event_participations: ["p-old"] };
    const target = (archived: string[]): TargetState => ({
      parentEvents: {
        "target-d1": null,
        "target-a-old": "event-old",
        "target-a-live": "event-live",
        "target-p-old": "event-old",
      },
      archived: new Set(archived),
    });

    it("excludes them from pending and lists them under the signature's sources", async () => {
      const result = await pendingOf(2024, ports(sources, maps, target(["event-old"])), plan([signatures]));
      expect(result.excluded).toEqual([
        {
          sourceTable: "document_signatures",
          targetTable: "document_signatures",
          parent: "document, application or participation",
          reason: "parent_event_archived",
          count: 3,
          sampleIds: ["g1", "g2", "g5"],
        },
      ]);
      expect(result.pending.flatMap((t) => t.sampleIds)).toEqual(["g3", "g4"]);
    });

    it("counts them pending again once the event is live", async () => {
      const result = await pendingOf(2024, ports(sources, maps, target([])), plan([signatures]));
      expect(result.excluded).toEqual([]);
      expect(result.pending.flatMap((t) => t.sampleIds)).toEqual(["g1", "g2", "g3", "g4", "g5"]);
    });
  });
});
