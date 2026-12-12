import { describe, expect, it, vi } from "vitest";

import type { IdMapWrite } from "./migration-id-map-write";
import { isReservedKey, KEY_TABLE_KEY, tableBindingId } from "./migration-key-bindings";
import type { MappingPlan, TableMapping } from "./migration-mapping-types";
import {
  importableSourceRows,
  type OrphanMember,
  type ProgressEvent,
  type RunnerPorts,
  runMigration,
  type SourceRow,
  type TargetRow,
} from "./migration-runner";

const PROFILES: TableMapping = {
  sourceTable: "members",
  targetTable: "profiles",
  enabled: true,
  idStrategy: { kind: "source_column", column: "auth_user_id" },
  columns: [
    { kind: "org_id", targetColumn: "org_id" },
    { kind: "copy", sourceColumn: "email", targetColumn: "email" },
  ],
  fkRemaps: [
    {
      sourceColumn: "referred_by_member_id",
      targetColumn: "referred_by_user_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "set_null",
    },
  ],
  fanouts: [
    {
      sourceColumn: "fee_tier_id",
      targetTable: "fee_assignments",
      whenNull: "skip",
      parentUserIdColumn: "user_id",
      yearColumn: "year",
      yearFrom: "year_joined_or_created_at",
      // No fee_tier_id copy: a fan-out cannot remap, and a raw tier id is refused (#2512). The fan-out
      // still runs for each member with a tier, which is what these tests exercise.
      columns: [{ kind: "org_id", targetColumn: "org_id" }],
    },
  ],
};

const MEMBER_CAMP_YEARS: TableMapping = {
  sourceTable: "member_camp_years",
  targetTable: "member_camp_years",
  enabled: true,
  idStrategy: { kind: "auto" },
  columns: [
    { kind: "org_id", targetColumn: "org_id" },
    { kind: "copy", sourceColumn: "year", targetColumn: "year" },
  ],
  fkRemaps: [
    {
      sourceColumn: "member_id",
      targetColumn: "user_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "skip_row",
    },
  ],
};

// The live-source shape: profile id IS the source auth id, and children carry `user_id` (a profile id)
// that must be remapped to the RESOLVED target auth id.
const PROFILES_AUTH_PROVISIONED: TableMapping = {
  sourceTable: "profiles",
  targetTable: "profiles",
  enabled: true,
  idStrategy: { kind: "auth_provisioned", column: "id" },
  columns: [{ kind: "org_id", targetColumn: "org_id" }],
  fkRemaps: [],
};

const MEMBER_CAMP_YEARS_AUTH: TableMapping = {
  sourceTable: "member_camp_years",
  targetTable: "member_camp_years",
  enabled: true,
  idStrategy: { kind: "auto" },
  columns: [{ kind: "org_id", targetColumn: "org_id" }],
  fkRemaps: [
    {
      sourceColumn: "user_id",
      targetColumn: "user_id",
      resolveVia: "member_id_to_profile_id",
      onUnresolved: "skip_row",
    },
  ],
};

function plan(tables: TableMapping[]): MappingPlan {
  return { version: 1, sourceProfile: "wafw", unmappedSourcePolicy: "warn", tables };
}

/** Default provisioner: gives every orphan a deterministic `prov-<id>` auth id. */
const provisionAll = (members: OrphanMember[]): Map<string, string> =>
  new Map(members.map((m) => [m.sourceMemberId, `prov-${m.sourceMemberId}`]));

/** A prior run's profiles, under the members key it bound to profiles as it wrote them (#2512). */
const priorMembers = (): Record<string, Map<string, string>> => ({
  members: new Map([["m1", "u1"]]),
  [KEY_TABLE_KEY]: new Map([["members", tableBindingId("profiles")]]),
});

function fakePorts(
  sources: Record<string, SourceRow[]>,
  seeded: Record<string, Map<string, string>> = {},
  provision: (members: OrphanMember[]) => Map<string, string> = provisionAll,
) {
  const writes: { table: string; rows: TargetRow[] }[] = [];
  const recorded: Record<string, Map<string, string>> = { ...seeded };
  const provisionCalls: OrphanMember[][] = [];
  const campYearCalls: { rows: { sourceUuid: string; row: TargetRow }[]; mapKey: string }[] = [];
  /** Target ids whose PK already exists: the fake writer conflict-ignores them, as the real one does. */
  const conflicts = new Set<string>();
  /** As the real writers: insert, then record the inserted rows' id-map entries with them. */
  const insert = (t: string, rows: TargetRow[], idMap: IdMapWrite): string[] => {
    writes.push({ table: t, rows });
    // A feed token row is keyed on its profile.
    const ids = rows.map((r) => String(r.id ?? r.profile_id)).filter((id) => !conflicts.has(id));
    const m = recorded[idMap.mapKey] ?? new Map();
    const kept = idMap.entries.filter((e) => ids.includes(e.targetId));
    for (const e of kept) m.set(e.sourceUuid, e.targetId);
    if (m.size > 0) recorded[idMap.mapKey] = m;
    // The real writers bind a key to its table with its first rows (#2512); the first binding stays.
    if (kept.length > 0 && !isReservedKey(idMap.mapKey)) {
      const bindings = recorded[KEY_TABLE_KEY] ?? new Map();
      if (!bindings.has(idMap.mapKey)) bindings.set(idMap.mapKey, tableBindingId(t));
      recorded[KEY_TABLE_KEY] = bindings;
    }
    return ids;
  };
  const ports: RunnerPorts = {
    readSource: async (t) => sources[t] ?? [],
    writeRows: async (t, rows, idMap) => insert(t, rows, idMap),
    // Year-keyed tables go through the event-checked writer; no year maps to an event here.
    resolveYearEvent: async () => ({ status: "missing" }),
    // Every tier and parent is annual here, so no row carries an event to check a participation for.
    loadFeeTierEvents: async (ids) => new Map(ids.map((id) => [id, null])),
    loadParentEvents: async (_table, ids) => new Map(ids.map((id) => [id, null])),
    loadParticipations: async () => new Set(),
    writeYearEventRows: async (t, rows, idMap) => ({
      insertedIds: insert(t, rows, idMap),
      archivedEventIds: [],
      changedYears: [],
    }),
    // Fake participation import: every row writes, keyed on its built row id, and maps itself.
    writeCampYearRows: async (rows, mapKey) => {
      campYearCalls.push({ rows, mapKey });
      if (rows.length > 0) writes.push({ table: "member_camp_years", rows: rows.map((r) => r.row) });
      const m = recorded[mapKey] ?? new Map();
      for (const r of rows) m.set(r.sourceUuid, String(r.row.id));
      if (rows.length > 0) recorded[mapKey] = m;
      return { insertedIds: rows.map((r) => String(r.row.id)), refused: 0, closed: 0, warnings: [] };
    },
    loadLookup: async (t) => recorded[t] ?? new Map(),
    provisionAuthUsers: async (members) => {
      provisionCalls.push(members);
      return provision(members);
    },
  };
  return { ports, writes, recorded, provisionCalls, campYearCalls, conflicts };
}

describe("runMigration", () => {
  it("writes profiles before children, resolves member FKs, injects org_id, and fans out", async () => {
    const { ports, writes } = fakePorts({
      members: [
        {
          id: "m1",
          auth_user_id: "u1",
          email: "a@x.co",
          referred_by_member_id: null,
          fee_tier_id: "ft1",
          year_joined: 2024,
        },
      ],
      member_camp_years: [{ id: "y1", member_id: "m1", year: 2024 }],
    });

    const result = await runMigration(plan([PROFILES, MEMBER_CAMP_YEARS]), "org-1", ports);

    // profiles (+ its fan-out) are written before the child table that references them.
    const order = writes.map((w) => w.table);
    expect(order.indexOf("profiles")).toBeLessThan(order.indexOf("member_camp_years"));

    const profile = writes.find((w) => w.table === "profiles")?.rows[0];
    expect(profile).toMatchObject({ id: "u1", org_id: "org-1", email: "a@x.co", referred_by_user_id: null });

    const feeRow = writes.find((w) => w.table === "fee_assignments")?.rows[0];
    expect(feeRow).toMatchObject({ user_id: "u1", org_id: "org-1", year: 2024 });

    const camp = writes.find((w) => w.table === "member_camp_years")?.rows[0];
    expect(camp).toMatchObject({ user_id: "u1", org_id: "org-1", year: 2024 });

    expect(result.tables.find((t) => t.targetTable === "member_camp_years")).toMatchObject({
      read: 1,
      inserted: 1,
      skipped: 0,
    });
  });

  // #2512: a fan-out cannot remap, so a raw source tier id copied onto fee_assignments is refused
  // before the run, never written as a tier the import did not create.
  it("refuses a fan-out that copies a raw fee tier id before anything is written", async () => {
    const tierCopy: TableMapping = {
      ...PROFILES,
      fanouts: PROFILES.fanouts?.map((fanout) => ({
        ...fanout,
        columns: [...fanout.columns, { kind: "copy", sourceColumn: "fee_tier_id", targetColumn: "fee_tier_id" }],
      })),
    };
    const { ports, writes } = fakePorts({
      members: [{ id: "m1", auth_user_id: "u1", email: "a@x.co", fee_tier_id: "ft1", year_joined: 2024 }],
    });

    await expect(runMigration(plan([tierCopy]), "org-1", ports)).rejects.toMatchObject({
      reason: "reference_unowned",
      message: expect.stringContaining("fee_assignments.fee_tier_id"),
    });
    expect(writes).toEqual([]);
  });

  it("keeps every tenant row stamped with the route org even if the plan maps org_id from source data", async () => {
    const poisonedProfiles: TableMapping = {
      ...PROFILES,
      columns: [...PROFILES.columns, { kind: "copy", sourceColumn: "org_id", targetColumn: "org_id" }],
      fanouts: PROFILES.fanouts?.map((fanout) => ({
        ...fanout,
        columns: [...fanout.columns, { kind: "copy", sourceColumn: "org_id", targetColumn: "org_id" }],
      })),
    };
    const poisonedCampYears: TableMapping = {
      ...MEMBER_CAMP_YEARS,
      columns: [...MEMBER_CAMP_YEARS.columns, { kind: "copy", sourceColumn: "org_id", targetColumn: "org_id" }],
    };
    const { ports, writes } = fakePorts({
      members: [
        {
          id: "m1",
          auth_user_id: "u1",
          email: "a@x.co",
          referred_by_member_id: null,
          fee_tier_id: "ft1",
          year_joined: 2024,
          org_id: "org-evil",
        },
      ],
      member_camp_years: [{ id: "y1", member_id: "m1", year: 2024, org_id: "org-evil" }],
    });

    await runMigration(plan([poisonedProfiles, poisonedCampYears]), "org-1", ports);

    expect(writes.flatMap((w) => w.rows).map((r) => r.org_id)).toEqual(["org-1", "org-1", "org-1"]);
  });

  it("drops a child row whose member FK can't be resolved under skip_row", async () => {
    const { ports, writes, recorded } = fakePorts({
      members: [{ id: "m1", auth_user_id: "u1", email: "a@x.co" }],
      member_camp_years: [{ id: "y1", member_id: "ghost", year: 2024 }],
    });

    const result = await runMigration(plan([PROFILES, MEMBER_CAMP_YEARS]), "org-1", ports);

    expect(writes.find((w) => w.table === "member_camp_years")).toBeUndefined();
    expect(result.tables.find((t) => t.targetTable === "member_camp_years")).toMatchObject({ inserted: 0, skipped: 1 });
    expect(recorded.member_camp_years).toBeUndefined();
  });

  it("skips a source row already imported (idempotent re-run)", async () => {
    const { ports, writes } = fakePorts(
      { members: [{ id: "m1", auth_user_id: "u1", email: "a@x.co" }] },
      priorMembers(),
    );

    const result = await runMigration(plan([PROFILES]), "org-1", ports);

    expect(writes.find((w) => w.table === "profiles")).toBeUndefined();
    expect(result.tables[0]).toMatchObject({ read: 1, inserted: 0, skipped: 1 });
  });

  it("ignores disabled tables", async () => {
    const { ports, writes } = fakePorts({ members: [{ id: "m1", auth_user_id: "u1", email: "a@x.co" }] });
    const result = await runMigration(plan([{ ...PROFILES, enabled: false }]), "org-1", ports);
    expect(writes).toHaveLength(0);
    expect(result.tables).toHaveLength(0);
  });

  it("resolves a self-referential member FK to a profile that appears later in the source", async () => {
    const { ports, writes } = fakePorts({
      members: [
        { id: "m1", auth_user_id: "u1", email: "a@x.co", referred_by_member_id: "m2" },
        { id: "m2", auth_user_id: "u2", email: "b@x.co", referred_by_member_id: null },
      ],
    });

    await runMigration(plan([PROFILES]), "org-1", ports);

    const rows = writes.find((w) => w.table === "profiles")?.rows ?? [];
    expect(rows.find((r) => r.id === "u1")).toMatchObject({ referred_by_user_id: "u2" });
  });

  it("regenerates a fan-out on re-run when the main row imported but the fan-out write was lost", async () => {
    // Prior run: profiles main committed (members map has m1), but the fee_assignments write failed
    // (its fan-out map is empty).
    const { ports, writes } = fakePorts(
      { members: [{ id: "m1", auth_user_id: "u1", email: "a@x.co", fee_tier_id: "ft1", year_joined: 2024 }] },
      priorMembers(),
    );

    await runMigration(plan([PROFILES]), "org-1", ports);

    // Main profile row is skipped (already imported)…
    expect(writes.find((w) => w.table === "profiles")).toBeUndefined();
    // …but the missing fee_assignments fan-out is regenerated for the existing member.
    const fee = writes.find((w) => w.table === "fee_assignments")?.rows[0];
    expect(fee).toMatchObject({ user_id: "u1", year: 2024 });
  });

  it("emits ordered progress events with per-table results", async () => {
    const { ports } = fakePorts({
      members: [{ id: "m1", auth_user_id: "u1", email: "a@x.co" }],
      member_camp_years: [{ id: "y1", member_id: "m1", year: 2024 }],
    });
    const events: ProgressEvent[] = [];

    await runMigration(plan([PROFILES, MEMBER_CAMP_YEARS]), "org-1", ports, { onProgress: (e) => events.push(e) });

    expect(events[0]).toEqual({
      type: "run_started",
      tables: [
        { targetTable: "profiles", sourceTable: "members" },
        { targetTable: "member_camp_years", sourceTable: "member_camp_years" },
      ],
    });
    expect(events.map((e) => e.type)).toEqual([
      "run_started",
      "table_started",
      "table_done",
      "table_started",
      "table_done",
      "run_done",
    ]);
    const childDone = events.find((e) => e.type === "table_done" && e.result.targetTable === "member_camp_years");
    expect(childDone?.type === "table_done" && childDone.result).toMatchObject({ status: "done", inserted: 1 });
  });

  it("captures a table error and keeps going (continue-on-error)", async () => {
    const { ports } = fakePorts({
      members: [{ id: "m1", auth_user_id: "u1", email: "a@x.co" }],
      member_camp_years: [{ id: "y1", member_id: "m1", year: 2024 }],
    });
    const readSource = ports.readSource;
    ports.readSource = (t) => (t === "member_camp_years" ? Promise.reject(new Error("boom")) : readSource(t));
    const events: ProgressEvent[] = [];

    const result = await runMigration(plan([PROFILES, MEMBER_CAMP_YEARS]), "org-1", ports, {
      onProgress: (e) => events.push(e),
    });

    expect(result.tables.find((t) => t.targetTable === "profiles")).toMatchObject({ status: "done" });
    expect(result.tables.find((t) => t.targetTable === "member_camp_years")).toMatchObject({
      status: "error",
      error: "boom",
      inserted: 0,
    });
    expect(events.some((e) => e.type === "table_error" && e.error === "boom")).toBe(true);
    expect(events.at(-1)?.type).toBe("run_done");
  });

  it("records a table error when an unresolved FK uses the `fail` policy", async () => {
    const failChild: TableMapping = {
      ...MEMBER_CAMP_YEARS,
      fkRemaps: [{ ...MEMBER_CAMP_YEARS.fkRemaps[0], onUnresolved: "fail" }],
    };
    const { ports } = fakePorts({
      members: [{ id: "m1", auth_user_id: "u1", email: "a@x.co" }],
      member_camp_years: [{ id: "y1", member_id: "ghost", year: 2024 }],
    });

    const result = await runMigration(plan([PROFILES, failChild]), "org-1", ports);

    expect(result.tables.find((t) => t.targetTable === "member_camp_years")).toMatchObject({ status: "error" });
  });

  it("runs only the requested tables when `only` is set", async () => {
    const { ports, writes } = fakePorts(
      { member_camp_years: [{ id: "y1", member_id: "m1", year: 2024 }] },
      // Members already imported on a prior run, so the child FK resolves without re-running profiles.
      priorMembers(),
    );

    const result = await runMigration(plan([PROFILES, MEMBER_CAMP_YEARS]), "org-1", ports, {
      only: new Set(["member_camp_years"]),
    });

    expect(result.tables.map((t) => t.targetTable)).toEqual(["member_camp_years"]);
    expect(result.tables[0]).toMatchObject({ inserted: 1, status: "done" });
    expect(writes.some((w) => w.table === "profiles")).toBe(false);
  });

  it("records id-map entries only for rows the DB actually inserted (conflict-ignored rows are not mapped)", async () => {
    const { ports, recorded, conflicts } = fakePorts({
      members: [
        { id: "m1", auth_user_id: "u1", email: "a@x.co" },
        { id: "m2", auth_user_id: "u2", email: "b@x.co" },
      ],
    });
    // u2's target row already exists (PK conflict) → only u1 is actually inserted.
    conflicts.add("u2");

    const result = await runMigration(plan([PROFILES]), "org-1", ports);

    expect(result.tables[0]).toMatchObject({ read: 2, inserted: 1 });
    // u1 is recorded; u2 is NOT — so a re-run re-attempts it instead of skipping it forever.
    expect(recorded.members?.get("m1")).toBe("u1");
    expect(recorded.members?.has("m2")).toBe(false);
  });

  it("drops a child of a member whose profile was conflict-ignored, instead of linking a pre-existing profile", async () => {
    const { ports, writes, conflicts } = fakePorts({
      members: [
        { id: "m1", auth_user_id: "u1", email: "a@x.co" },
        { id: "m2", auth_user_id: "u2", email: "b@x.co" },
      ],
      member_camp_years: [
        { id: "y1", member_id: "m1", year: 2024 },
        { id: "y2", member_id: "m2", year: 2024 },
      ],
    });
    // u2's profile already exists (PK conflict) and isn't ours — it is not inserted this run.
    conflicts.add("u2");

    const result = await runMigration(plan([PROFILES, MEMBER_CAMP_YEARS]), "org-1", ports);

    // m2 was dropped from the member lookup, so its child resolves to nothing and is skip_row-dropped;
    // only m1's child is written, pointing at the profile we actually created.
    const camp = writes.find((w) => w.table === "member_camp_years");
    expect(camp?.rows.map((r) => r.user_id)).toEqual(["u1"]);
    expect(result.tables.find((t) => t.targetTable === "member_camp_years")).toMatchObject({ inserted: 1, skipped: 1 });
  });

  it("finishes the table in progress when the time budget runs out, then starts no new table", async () => {
    const { ports, writes } = fakePorts({
      members: [{ id: "m1", auth_user_id: "u1", email: "a@x.co" }],
      member_camp_years: [{ id: "y1", member_id: "m1", year: 2024 }],
    });
    // In budget when profiles starts; spent by the time it ends.
    const outOfTime = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
    const events: ProgressEvent[] = [];

    const result = await runMigration(plan([PROFILES, MEMBER_CAMP_YEARS]), "org-1", ports, {
      outOfTime,
      onProgress: (e) => events.push(e),
    });

    // Its fee assignment fan-out waited for camp years, which never started, so profiles is left for
    // "Re-run incomplete" too.
    expect(result.tables).toEqual([
      expect.objectContaining({ targetTable: "profiles", status: "incomplete", inserted: 1 }),
    ]);
    expect(writes.map((w) => w.table)).toEqual(["profiles"]);
    expect(result.remaining).toEqual(["member_camp_years"]);
    expect(result.warnings).toContain(
      'The import stopped before the time limit with 1 table(s) not started. Press "Re-run incomplete" to continue.',
    );
    expect(events.filter((e) => e.type === "table_started")).toHaveLength(1);
  });

  it("stops before processing any table when the abort signal is already aborted", async () => {
    const { ports, writes } = fakePorts({ members: [{ id: "m1", auth_user_id: "u1", email: "a@x.co" }] });
    const controller = new AbortController();
    controller.abort();
    const events: ProgressEvent[] = [];

    const result = await runMigration(plan([PROFILES]), "org-1", ports, {
      signal: controller.signal,
      onProgress: (e) => events.push(e),
    });

    expect(result.tables).toHaveLength(0);
    expect(writes).toHaveLength(0);
    // run_started + run_done still bracket the (empty) run — no table_started for the aborted table.
    expect(events.map((e) => e.type)).toEqual(["run_started", "run_done"]);
  });

  it("provisions an auth user for an orphan member and stamps supabase_user_id + the child FK", async () => {
    const { ports, writes, provisionCalls } = fakePorts({
      members: [{ id: "m1", auth_user_id: null, email: "new@x.co", name: "New Member" }],
      member_camp_years: [{ id: "y1", member_id: "m1", year: 2024 }],
    });

    await runMigration(plan([PROFILES, MEMBER_CAMP_YEARS]), "org-1", ports);

    // The orphan was sent to provisioning with its email + name.
    expect(provisionCalls).toEqual([[{ sourceMemberId: "m1", email: "new@x.co", name: "New Member" }]]);
    // profile.id AND supabase_user_id both carry the provisioned auth id.
    expect(writes.find((w) => w.table === "profiles")?.rows[0]).toMatchObject({
      id: "prov-m1",
      supabase_user_id: "prov-m1",
      org_id: "org-1",
      email: "new@x.co",
    });
    // The child resolves its member FK to the provisioned id.
    expect(writes.find((w) => w.table === "member_camp_years")?.rows[0]).toMatchObject({ user_id: "prov-m1" });
  });

  it("does not provision a member that already has an auth user, but still stamps supabase_user_id", async () => {
    const { ports, writes, provisionCalls } = fakePorts({
      members: [{ id: "m1", auth_user_id: "u1", email: "a@x.co" }],
    });

    await runMigration(plan([PROFILES]), "org-1", ports);

    expect(provisionCalls).toEqual([]); // no orphans → provisioner never called
    expect(writes.find((w) => w.table === "profiles")?.rows[0]).toMatchObject({ id: "u1", supabase_user_id: "u1" });
  });

  it("skips an unprovisionable orphan member and its children", async () => {
    const { ports, writes } = fakePorts(
      {
        members: [{ id: "m1", auth_user_id: null, email: "bad@x.co", name: null }],
        member_camp_years: [{ id: "y1", member_id: "m1", year: 2024 }],
      },
      {},
      () => new Map(), // provisioner resolves nothing for the orphan
    );

    const result = await runMigration(plan([PROFILES, MEMBER_CAMP_YEARS]), "org-1", ports);

    expect(writes.find((w) => w.table === "profiles")?.rows ?? []).toHaveLength(0);
    expect(result.tables.find((t) => t.targetTable === "profiles")).toMatchObject({ inserted: 0, skipped: 1 });
    // The child drops because its member FK never resolved (memberLookup unseeded).
    expect(writes.find((w) => w.table === "member_camp_years")?.rows ?? []).toHaveLength(0);
  });

  it("emits auth_provision_started/done around orphan provisioning, inside the profiles table run", async () => {
    const { ports } = fakePorts({
      members: [
        { id: "m1", auth_user_id: null, email: "new1@x.co", name: "One" },
        { id: "m2", auth_user_id: "u2", email: "two@x.co" },
      ],
    });
    const events: ProgressEvent[] = [];

    await runMigration(plan([PROFILES]), "org-1", ports, { onProgress: (e) => events.push(e) });

    const types = events.map((e) => e.type);
    expect(events.find((e) => e.type === "auth_provision_started")).toMatchObject({ count: 1 }); // only the orphan
    expect(events.find((e) => e.type === "auth_provision_done")).toMatchObject({ provisioned: 1 });
    expect(types.indexOf("table_started")).toBeLessThan(types.indexOf("auth_provision_started"));
    expect(types.indexOf("auth_provision_started")).toBeLessThan(types.indexOf("auth_provision_done"));
    expect(types.indexOf("auth_provision_done")).toBeLessThan(types.indexOf("table_done"));
  });

  it("drops a second member that resolves to the same auth id (shared-email link)", async () => {
    // Two orphans whose (shared) email links BOTH to the same existing auth id.
    const { ports, writes } = fakePorts(
      {
        members: [
          { id: "m1", auth_user_id: null, email: "shared@x.co", name: "A" },
          { id: "m2", auth_user_id: null, email: "shared@x.co", name: "B" },
        ],
        member_camp_years: [{ id: "y2", member_id: "m2", year: 2024 }],
      },
      {},
      () =>
        new Map([
          ["m1", "AUTH1"],
          ["m2", "AUTH1"],
        ]),
    );

    const result = await runMigration(plan([PROFILES, MEMBER_CAMP_YEARS]), "org-1", ports);

    // Only ONE profile row with id AUTH1 is written (the first claimant); the second is skipped.
    const profileRows = writes.find((w) => w.table === "profiles")?.rows ?? [];
    expect(profileRows).toHaveLength(1);
    expect(profileRows[0]).toMatchObject({ id: "AUTH1" });
    expect(result.tables.find((t) => t.targetTable === "profiles")).toMatchObject({ inserted: 1, skipped: 1 });
    // m2's child does NOT merge into m1's profile — it drops (m2 was never seeded into memberLookup).
    expect(writes.find((w) => w.table === "member_camp_years")?.rows ?? []).toHaveLength(0);
  });

  it("prefers an explicit auth_user_id member over an orphan provisioned to the same id (order-independent)", async () => {
    // Orphan m1 is FIRST and (artificially) provisions to AUTH1; m2 (second) OWNS AUTH1 explicitly.
    // Distinct emails let the written profile identify the winner.
    const { ports, writes } = fakePorts(
      {
        members: [
          { id: "m1", auth_user_id: null, email: "orphan@x.co", name: "Orphan" },
          { id: "m2", auth_user_id: "AUTH1", email: "owner@x.co", name: "RealOwner" },
        ],
        member_camp_years: [
          { id: "y1", member_id: "m1", year: 2024 },
          { id: "y2", member_id: "m2", year: 2024 },
        ],
      },
      {},
      () => new Map([["m1", "AUTH1"]]),
    );

    await runMigration(plan([PROFILES, MEMBER_CAMP_YEARS]), "org-1", ports);

    // One profile with id AUTH1, and it's the explicit owner m2 (email owner@x.co) — not the orphan m1
    // — despite m1 coming first in source order.
    const profileRows = writes.find((w) => w.table === "profiles")?.rows ?? [];
    expect(profileRows).toHaveLength(1);
    expect(profileRows[0]).toMatchObject({ id: "AUTH1", email: "owner@x.co" });
    // Exactly one child imports (m2's, → AUTH1); the dropped m1's child drops with it.
    const campRows = writes.find((w) => w.table === "member_camp_years")?.rows ?? [];
    expect(campRows).toHaveLength(1);
    expect(campRows[0]).toMatchObject({ user_id: "AUTH1" });
  });

  it("errors the profiles table when its id strategy is not source_column/auth_provisioned", async () => {
    const badProfiles: TableMapping = { ...PROFILES, idStrategy: { kind: "auto" } };
    const { ports } = fakePorts({ members: [{ id: "m1", auth_user_id: null, email: "a@x.co", name: "A" }] });

    const result = await runMigration(plan([badProfiles]), "org-1", ports);

    expect(result.tables.find((t) => t.targetTable === "profiles")).toMatchObject({ status: "error" });
  });

  it("refuses source_column auth ids from a foreign source project (PLAT-01)", async () => {
    // A foreign source's auth_user_id is attacker-controlled: it must not become a profile's auth id.
    const { ports, writes } = fakePorts({ members: [{ id: "m1", auth_user_id: "victim-id", email: "v@x.co" }] });
    ports.sourceAuthIdsForeign = true;

    const result = await runMigration(plan([PROFILES]), "org-1", ports);

    expect(result.tables.find((t) => t.targetTable === "profiles")).toMatchObject({ status: "error" });
    expect(writes.find((w) => w.table === "profiles")).toBeUndefined();
  });

  it("rejects plan columns that alias the stamped supabase user id or org (PLAT-01)", async () => {
    // toDrizzleRow lets a property-form key beat its snake_case twin, so these must never reach a write.
    const hostile: TableMapping = {
      ...PROFILES,
      columns: [
        ...PROFILES.columns,
        { kind: "copy", sourceColumn: "email", targetColumn: "supabaseUserId" },
        { kind: "copy", sourceColumn: "email", targetColumn: "orgId" },
      ],
    };
    const { ports, writes } = fakePorts({ members: [{ id: "m1", auth_user_id: "u1", email: "a@x.co" }] });

    await expect(runMigration(plan([hostile]), "org-1", ports)).rejects.toThrow(/alias/);
    expect(writes).toEqual([]);
  });

  // ── auth_provisioned (fresh-target cutover) ──

  it("auth_provisioned provisions EVERY member and keys the profile + child FK on the resolved id", async () => {
    const { ports, writes, provisionCalls } = fakePorts(
      {
        profiles: [
          { id: "src-auth-1", email: "a@x.co", name: "A" },
          { id: "src-auth-2", email: "b@x.co", name: "B" },
        ],
        member_camp_years: [
          { id: "y1", user_id: "src-auth-1", year: 2024 },
          { id: "y2", user_id: "src-auth-2", year: 2024 },
        ],
      },
      {},
      (members) => new Map(members.map((m) => [m.sourceMemberId, `tgt-${m.sourceMemberId}`])),
    );

    await runMigration(plan([PROFILES_AUTH_PROVISIONED, MEMBER_CAMP_YEARS_AUTH]), "org-1", ports);

    // Unlike the orphan path, BOTH members are sent to provisioning, each carrying its source auth id
    // as the desired target id.
    expect(provisionCalls[0].map((m) => m.desiredId)).toEqual(["src-auth-1", "src-auth-2"]);
    // profile.id = resolved target auth id; supabase_user_id is the same.
    const profileRows = writes.find((w) => w.table === "profiles")?.rows ?? [];
    expect(profileRows[0]).toMatchObject({ id: "tgt-src-auth-1", supabase_user_id: "tgt-src-auth-1" });
    expect(profileRows[1]).toMatchObject({ id: "tgt-src-auth-2", supabase_user_id: "tgt-src-auth-2" });
    // children remap the source profile id to the RESOLVED target id.
    const campRows = writes.find((w) => w.table === "member_camp_years")?.rows ?? [];
    expect(campRows[0]).toMatchObject({ user_id: "tgt-src-auth-1" });
    expect(campRows[1]).toMatchObject({ user_id: "tgt-src-auth-2" });
  });

  it("auth_provisioned follows a linked existing target user and remaps children to the linked id", async () => {
    // The 4 pre-existing target accounts: the source auth id is already taken by a DIFFERENT target
    // user, so provisioning links the existing one — profiles.id and the child FK must use the LINKED id,
    // not the source id, or the member's rows point at a non-existent target auth user.
    const { ports, writes } = fakePorts(
      {
        profiles: [{ id: "src-auth-1", email: "existing@x.co", name: "A" }],
        member_camp_years: [{ id: "y1", user_id: "src-auth-1", year: 2024 }],
      },
      {},
      () => new Map([["src-auth-1", "existing-target-id"]]),
    );

    await runMigration(plan([PROFILES_AUTH_PROVISIONED, MEMBER_CAMP_YEARS_AUTH]), "org-1", ports);

    expect(writes.find((w) => w.table === "profiles")?.rows[0]).toMatchObject({
      id: "existing-target-id",
      supabase_user_id: "existing-target-id",
    });
    expect(writes.find((w) => w.table === "member_camp_years")?.rows[0]).toMatchObject({
      user_id: "existing-target-id",
    });
  });

  it("auth_provisioned skips a member that cannot be provisioned and its children", async () => {
    const { ports, writes } = fakePorts(
      {
        profiles: [{ id: "src-auth-1", email: "bad@x.co", name: "A" }],
        member_camp_years: [{ id: "y1", user_id: "src-auth-1", year: 2024 }],
      },
      {},
      () => new Map(), // provisioner resolves nothing
    );

    const result = await runMigration(plan([PROFILES_AUTH_PROVISIONED, MEMBER_CAMP_YEARS_AUTH]), "org-1", ports);

    expect(writes.find((w) => w.table === "profiles")?.rows ?? []).toHaveLength(0);
    expect(result.tables.find((t) => t.targetTable === "profiles")).toMatchObject({ inserted: 0, skipped: 1 });
    expect(writes.find((w) => w.table === "member_camp_years")?.rows ?? []).toHaveLength(0);
  });

  // ── Same-name auto-copy (PLA-1307) ──

  it("auto-copies same-name source columns the plan does not map explicitly", async () => {
    // PROFILES maps only org_id + email; role/status have same-named target columns and must copy, or
    // the INSERT fails on profiles' NOT NULL columns (the validator assumes this auto-copy).
    const mapping: TableMapping = {
      sourceTable: "members",
      targetTable: "profiles",
      enabled: true,
      idStrategy: { kind: "source_column", column: "auth_user_id" },
      columns: [
        { kind: "org_id", targetColumn: "org_id" },
        { kind: "copy", sourceColumn: "email", targetColumn: "email" },
      ],
      fkRemaps: [],
    };
    const { ports, writes } = fakePorts({
      members: [{ id: "m1", auth_user_id: "u1", email: "a@x.co", role: "member", status: "active" }],
    });

    await runMigration(plan([mapping]), "org-1", ports);

    expect(writes.find((w) => w.table === "profiles")?.rows[0]).toMatchObject({
      email: "a@x.co",
      role: "member",
      status: "active",
    });
  });

  it("does not auto-copy into a GENERATED target column", async () => {
    // profiles.name is GENERATED — copying the source name would fail the INSERT.
    const mapping: TableMapping = {
      sourceTable: "members",
      targetTable: "profiles",
      enabled: true,
      idStrategy: { kind: "source_column", column: "auth_user_id" },
      columns: [{ kind: "org_id", targetColumn: "org_id" }],
      fkRemaps: [],
    };
    const { ports, writes } = fakePorts({
      members: [{ id: "m1", auth_user_id: "u1", name: "Gen Name", email: "a@x.co" }],
    });

    await runMigration(plan([mapping]), "org-1", ports);

    expect(writes.find((w) => w.table === "profiles")?.rows[0]).not.toHaveProperty("name");
  });

  // ── Cross-table FK remap (PLA-1307) ──

  it("resolves a table_id FK remap through the referenced table's id-map", async () => {
    // dues_payments.payment_id → payments.id; payments gets a fresh PK, so the source value must
    // resolve through the payments id-map rather than auto-copy the stale source id.
    const DUES: TableMapping = {
      sourceTable: "dues_payments",
      targetTable: "dues_payments",
      enabled: true,
      idStrategy: { kind: "auto" },
      columns: [{ kind: "org_id", targetColumn: "org_id" }],
      fkRemaps: [
        {
          sourceColumn: "payment_id",
          targetColumn: "payment_id",
          resolveVia: "table_id",
          mapKey: "payments",
          onUnresolved: "skip_row",
        },
      ],
    };
    const { ports, writes } = fakePorts(
      { dues_payments: [{ id: "d1", payment_id: "pay1", year: 2025 }] },
      { payments: new Map([["pay1", "tgt-pay1"]]) },
    );

    await runMigration(plan([DUES]), "org-1", ports);

    expect(writes.find((w) => w.table === "dues_payments")?.rows[0]).toMatchObject({ payment_id: "tgt-pay1" });
  });

  it("skips a row whose table_id FK is not in the referenced id-map", async () => {
    const DUES: TableMapping = {
      sourceTable: "dues_payments",
      targetTable: "dues_payments",
      enabled: true,
      idStrategy: { kind: "auto" },
      columns: [{ kind: "org_id", targetColumn: "org_id" }],
      fkRemaps: [
        {
          sourceColumn: "payment_id",
          targetColumn: "payment_id",
          resolveVia: "table_id",
          mapKey: "payments",
          onUnresolved: "skip_row",
        },
      ],
    };
    const { ports, writes } = fakePorts({ dues_payments: [{ id: "d1", payment_id: "missing" }] }, {});

    const result = await runMigration(plan([DUES]), "org-1", ports);

    expect(writes.find((w) => w.table === "dues_payments")?.rows ?? []).toHaveLength(0);
    expect(result.tables.find((t) => t.targetTable === "dues_payments")).toMatchObject({ inserted: 0, skipped: 1 });
  });

  // #2512: payment_id names a payments row, so a remap with no key is refused before the run.
  it("refuses a table_id remap that omits mapKey before anything is written (fail fast, no silent skip)", async () => {
    const BAD: TableMapping = {
      sourceTable: "dues_payments",
      targetTable: "dues_payments",
      enabled: true,
      idStrategy: { kind: "auto" },
      columns: [{ kind: "org_id", targetColumn: "org_id" }],
      fkRemaps: [
        { sourceColumn: "payment_id", targetColumn: "payment_id", resolveVia: "table_id", onUnresolved: "skip_row" },
      ],
    };
    const { ports, writes } = fakePorts({ dues_payments: [{ id: "d1", payment_id: "p1" }] });

    await expect(runMigration(plan([BAD]), "org-1", ports)).rejects.toMatchObject({ reason: "reference_unowned" });
    expect(writes).toEqual([]);
  });

  // #2512 (Copilot r4562590121): the writer keeps a property-form alias over the DB name, so an alias
  // would pass a rule keyed on the DB name and override the value the importer sets under it.
  describe("a target column named by its alias", () => {
    const TIER = "00000000-0000-4000-8000-0000000000f1";
    const assignments = (extra: Partial<TableMapping>): TableMapping => ({
      sourceTable: "fee_assignments",
      targetTable: "fee_assignments",
      enabled: true,
      idStrategy: { kind: "auto" },
      columns: [{ kind: "org_id", targetColumn: "org_id" }],
      fkRemaps: [],
      ...extra,
    });
    const tierRemap = {
      sourceColumn: "fee_tier_id",
      targetColumn: "fee_tier_id",
      resolveVia: "table_id",
      mapKey: "fee_tiers",
      onUnresolved: "set_null",
    } as const;

    it.each([
      [
        "a feeTierId constant",
        assignments({ columns: [{ kind: "constant", targetColumn: "feeTierId", value: TIER }] }),
      ],
      [
        "a feeTierId copy",
        assignments({ columns: [{ kind: "copy", sourceColumn: "fee_tier_id", targetColumn: "feeTierId" }] }),
      ],
      [
        "the alias beside an owned snake-case remap",
        assignments({
          columns: [{ kind: "constant", targetColumn: "feeTierId", value: TIER }],
          fkRemaps: [tierRemap],
        }),
      ],
      [
        "an alias in a fan-out",
        {
          ...assignments({}),
          sourceTable: "members",
          targetTable: "member_camp_years",
          fanouts: [
            {
              sourceColumn: "fee_tier_id",
              targetTable: "fee_assignments",
              whenNull: "skip",
              parentUserIdColumn: "user_id",
              yearColumn: "year",
              yearFrom: "year_joined_or_created_at",
              columns: [{ kind: "constant", targetColumn: "userId", value: TIER }],
            },
          ],
        } satisfies TableMapping,
      ],
    ])("refuses %s before anything is written", async (_name, mapping) => {
      const { ports, writes } = fakePorts({ fee_assignments: [{ id: "a1", fee_tier_id: "t1" }] });

      await expect(runMigration(plan([mapping]), "org-1", ports)).rejects.toMatchObject({ reason: "column_aliased" });
      expect(writes).toEqual([]);
    });

    it("still runs the owned snake-case remap alone", async () => {
      const { ports } = fakePorts({ fee_assignments: [] });

      await expect(runMigration(plan([assignments({ fkRemaps: [tierRemap] })]), "org-1", ports)).resolves.toBeDefined();
    });
  });

  it("maps source values onto the target's allowed set and falls back for unknowns (value_map)", async () => {
    const M: TableMapping = {
      sourceTable: "important_dates",
      targetTable: "important_dates",
      enabled: true,
      idStrategy: { kind: "auto" },
      columns: [
        { kind: "org_id", targetColumn: "org_id" },
        {
          kind: "value_map",
          sourceColumn: "category",
          targetColumn: "category",
          map: { meeting: "event", tickets: "tickets" },
          fallback: "other",
        },
      ],
      fkRemaps: [],
    };
    const { ports, writes } = fakePorts({
      important_dates: [
        { id: "d1", category: "meeting" },
        { id: "d2", category: "tickets" },
        { id: "d3", category: "weird" },
        { id: "d4", category: null },
      ],
    });

    await runMigration(plan([M]), "org-1", ports);

    const rows = writes.find((w) => w.table === "important_dates")?.rows ?? [];
    expect(rows[0]).toMatchObject({ category: "event" });
    expect(rows[1]).toMatchObject({ category: "tickets" });
    expect(rows[2]).toMatchObject({ category: "other" });
    expect(rows[3]).toMatchObject({ category: null });
  });
});

it("splits WAF payer requests, isolates resumable IDs, and preserves the selected camp year", async () => {
  const { WAFW_DEFAULT_PLAN } = await import("./wafw-default-mapping");
  const tables = WAFW_DEFAULT_PLAN.tables
    .filter((t) => ["profiles", "shelter_assignments", "shelter_payer_requests"].includes(t.targetTable))
    .map(
      (t): TableMapping =>
        t.targetTable === "profiles"
          ? { ...t, enabled: false }
          : t.targetTable === "shelter_payer_requests"
            ? { ...t, columns: [...t.columns, { kind: "constant", targetColumn: "year", value: "2024" }] }
            : t,
    );
  const { ports, writes, recorded } = fakePorts(
    {
      shelter_assignments: [
        { id: "assigned", user_id: "a", shelter_id: "s", status: "confirmed" },
        { id: "pending", user_id: "a", shelter_id: null, status: "pending", requested_payer_user_id: "b" },
      ],
    },
    {
      profiles: new Map([
        ["a", "target-a"],
        ["b", "target-b"],
      ]),
      shelters: new Map([["s", "target-s"]]),
    },
  );
  await runMigration(plan(tables), "org-1", ports);
  expect(writes.find((w) => w.table === "shelter_assignments")?.rows).toHaveLength(1);
  expect(writes.find((w) => w.table === "shelter_payer_requests")?.rows).toEqual([
    expect.objectContaining({ requester_id: "target-a", payer_id: "target-b", year: 2024, org_id: "org-1" }),
  ]);
  expect(recorded.shelter_assignments.has("pending")).toBe(false);
  expect(recorded["shelter_assignments:payer_requests"].has("assigned")).toBe(false);
  await runMigration(plan(tables), "org-1", ports);
  expect(writes).toHaveLength(2);
});

it("preserves ordered editable contract HTML, external URLs, and signature evidence", async () => {
  const { WAFW_DEFAULT_PLAN } = await import("./wafw-default-mapping");
  const tables = WAFW_DEFAULT_PLAN.tables
    .filter((t) => ["profiles", "documents", "document_signatures"].includes(t.targetTable))
    .map((t) => (t.targetTable === "profiles" ? { ...t, enabled: false } : t));
  const { ports, writes } = fakePorts(
    {
      documents: [
        {
          id: "doc",
          name: "Agreement",
          external_url: "https://example.org/doc",
          html_content: "old",
          is_active: true,
          document_type: "required",
          created_at: "2024-01-02T00:00:00Z",
        },
      ],
      contract_sections: [
        { id: "second", document_id: "doc", title: "Two", body_html: "<p>two</p>", sort_order: 2 },
        { id: "first", document_id: "doc", title: "One", body_html: "<p>one</p>", sort_order: 1 },
      ],
      document_signatures: [
        {
          id: "sig",
          document_id: "doc",
          user_id: "a",
          legal_name: "A Name",
          signed_content_snapshot: "<p>Signed</p>",
          user_agent: "UA",
        },
      ],
    },
    { profiles: new Map([["a", "target-a"]]) },
  );
  await runMigration(plan(tables), "org-1", ports);
  expect(writes.find((w) => w.table === "documents")?.rows[0]).toMatchObject({
    external_url: "https://example.org/doc",
    source: "generated",
    published_at: "2024-01-02T00:00:00Z",
    requires_esignature: true,
    content: {
      title: "Agreement",
      sections: [
        { id: "first", heading: "One", body: "<p>one</p>", format: "html" },
        { id: "second", heading: "Two", body: "<p>two</p>", format: "html" },
      ],
    },
  });
  expect(writes.find((w) => w.table === "document_signatures")?.rows[0]).toMatchObject({
    signer_name: "A Name",
    signed_content: "<p>Signed</p>",
    user_agent: "UA",
  });
});

it("preserves WAF contract letterhead through the organization settings merge port", async () => {
  const { WAFW_DEFAULT_PLAN } = await import("./wafw-default-mapping");
  const mapping = WAFW_DEFAULT_PLAN.tables.find((table) => table.targetTable === "app_config");
  if (!mapping) throw new Error("Missing app config mapping");
  const { ports, writes } = fakePorts({
    app_config: [
      {
        id: "config",
        camp_name: "Camp",
        legal_entity: "Camp LLC",
        logo_path: "https://example.org/logo.png",
        address_lines: ["A street"],
        contract_footer_text: "Legal footer",
      },
    ],
  });
  const merged: Record<string, unknown>[] = [];
  ports.mergeContractTemplate = async (template) => {
    merged.push(template);
  };
  await runMigration(plan([mapping]), "org-a", ports);
  expect(merged).toEqual([
    {
      campName: "Camp",
      legalEntity: "Camp LLC",
      logoUrl: "https://example.org/logo.png",
      addressLines: ["A street"],
      footerText: "Legal footer",
    },
  ]);
  expect(writes[0]?.rows[0]).not.toHaveProperty("legal_entity");
});

/** Profiles imported on an earlier run: disabled here, but it names the member id-map children resolve through. */
const PROFILES_SEEDED: TableMapping = { ...PROFILES_AUTH_PROVISIONED, enabled: false };

/** The default plan's mapping for a target, with optional overrides. */
async function defaultMapping(target: string, overrides: Partial<TableMapping> = {}): Promise<TableMapping> {
  const { WAFW_DEFAULT_PLAN } = await import("./wafw-default-mapping");
  const mapping = WAFW_DEFAULT_PLAN.tables.find((table) => table.targetTable === target);
  if (!mapping) throw new Error(`missing ${target} mapping`);
  return { ...mapping, ...overrides };
}

describe("base dues provider selection", () => {
  const sources = {
    givebutter_active_tier: [
      { tier: "base_dues", campaign_id: 12, item_id: 34 },
      { tier: "rv_30amp", campaign_id: 56, item_id: 78 },
    ],
    fee_tiers: [
      { id: "src-base-2025", name: "base", year: 2025 },
      { id: "src-base-2026", name: "base", year: 2026 },
      { id: "src-std-2026", name: "standard", year: 2026 },
    ],
  };
  const feeTierMap = { fee_tiers: new Map([["src-base-2026", "target-tier-2026"]]) };

  it("resolves the target tier through the fee_tiers id-map for the operator's camp year", async () => {
    const mapping = await defaultMapping("givebutter_tier_mappings", { campYear: 2026 });
    const { ports, writes } = fakePorts(sources, feeTierMap);
    const verified: [string, number][] = [];
    ports.validateBaseDuesTier = async (id, year) => {
      verified.push([id, year]);
    };
    const result = await runMigration(plan([mapping]), "org-a", ports);
    expect(verified).toEqual([["target-tier-2026", 2026]]);
    expect(writes.flatMap((write) => write.rows)).toHaveLength(1);
    expect(writes[0]?.rows[0]).toMatchObject({
      org_id: "org-a",
      fee_tier_id: "target-tier-2026",
      campaign_id: "12",
      item_id: "34",
    });
    // The rv selection has no target mapping: reported, not silently dropped.
    expect(result.tables[0]).toMatchObject({ status: "done" });
    expect(result.tables[0]?.warnings?.[0]).toMatch(/rv_30amp/);
  });

  it("fails the table without a camp year, before writing", async () => {
    const mapping = await defaultMapping("givebutter_tier_mappings");
    const { ports, writes } = fakePorts(sources, feeTierMap);
    ports.validateBaseDuesTier = async () => undefined;
    const result = await runMigration(plan([mapping]), "org-a", ports);
    expect(result.tables[0]).toMatchObject({ status: "error", error: expect.stringMatching(/camp year/) });
    expect(writes).toEqual([]);
  });

  it("fails when the source base tier for that year has not been imported", async () => {
    const mapping = await defaultMapping("givebutter_tier_mappings", { campYear: 2025 });
    const { ports, writes } = fakePorts(sources, feeTierMap);
    ports.validateBaseDuesTier = async () => undefined;
    const result = await runMigration(plan([mapping]), "org-a", ports);
    expect(result.tables[0]).toMatchObject({ status: "error", error: expect.stringMatching(/Import the source 2025/) });
    expect(writes).toEqual([]);
  });

  it("fails when the imported tier does not validate as the year's active base_dues tier", async () => {
    const mapping = await defaultMapping("givebutter_tier_mappings", { campYear: 2026 });
    const { ports, writes } = fakePorts(sources, feeTierMap);
    ports.validateBaseDuesTier = async () => {
      throw new Error("not the active base_dues tier for 2026");
    };
    const result = await runMigration(plan([mapping]), "org-a", ports);
    expect(result.tables[0]).toMatchObject({ status: "error", error: "not the active base_dues tier for 2026" });
    expect(writes).toEqual([]);
  });

  it("rejects an explicit fee_tier_id mapping instead of trusting a typed-in UUID", async () => {
    const base = await defaultMapping("givebutter_tier_mappings", { campYear: 2026 });
    const mapping: TableMapping = {
      ...base,
      columns: [...base.columns, { kind: "constant", targetColumn: "fee_tier_id", value: "typed-uuid" }],
    };
    const { ports, writes } = fakePorts(sources, feeTierMap);
    ports.validateBaseDuesTier = async () => undefined;
    // #2512: refused before the run, as every write onto a reference to an imported parent but a remap.
    await expect(runMigration(plan([mapping]), "org-a", ports)).rejects.toMatchObject({
      reason: "reference_unowned",
      message: expect.stringContaining("givebutter_tier_mappings.fee_tier_id"),
    });
    expect(writes).toEqual([]);
  });
});

it("renames the legacy base fee tier to base_dues and passes other tier names through", async () => {
  const mapping = await defaultMapping("fee_tiers");
  const { ports, writes } = fakePorts({
    fee_tiers: [
      { id: "a", name: "base", display_name: "Base Dues", amount: 995, year: 2026 },
      { id: "b", name: "rv_30amp", display_name: "RV 30A", amount: 100, year: 2026 },
    ],
  });
  await runMigration(plan([mapping]), "org-a", ports);
  expect(writes[0]?.rows.map((row) => row.name)).toEqual(["base_dues", "rv_30amp"]);
});

describe("scholarship discount codes", () => {
  const scholarships = [
    {
      id: "sch-1",
      user_id: "a",
      promo_code: "WAFFLE50",
      discount_amount: 50,
      reason: "need",
      status: "assigned",
      year: 2026,
      givebutter_discount_code_id: 901,
      givebutter_active: true,
      givebutter_used: 0,
      givebutter_last_synced_at: "2026-01-01T00:00:00Z",
    },
    {
      id: "sch-2",
      user_id: "b",
      promo_code: "OLD25",
      discount_amount: 25,
      status: "used",
      year: 2025,
      givebutter_discount_code_id: null,
      givebutter_active: null,
      givebutter_used: null,
    },
  ];

  it("synthesizes a one-use code per scholarship and links the scholarship to it", async () => {
    const codes = await defaultMapping("discount_codes");
    const sch = await defaultMapping("scholarships");
    const { ports, writes, recorded } = fakePorts(
      { scholarships, givebutter_active_tier: [{ tier: "base_dues", campaign_id: 12, item_id: 34 }] },
      {
        profiles: new Map([
          ["a", "target-a"],
          ["b", "target-b"],
        ]),
      },
    );
    await runMigration(plan([PROFILES_SEEDED, sch, codes]), "org-a", ports);

    const codeRows = writes.find((w) => w.table === "discount_codes")?.rows ?? [];
    expect(codeRows[0]).toMatchObject({
      org_id: "org-a",
      code: "WAFFLE50",
      discount_value: 50,
      discount_type: "fixed",
      year: 2026,
      max_uses: 1,
      applies_to: ["base_dues"],
      is_active: true,
      current_uses: 0,
      givebutter_discount_code_id: "901",
      givebutter_campaign_id: "12",
    });
    // A never-synced code: no provider linkage, state from the scholarship status.
    expect(codeRows[1]).toMatchObject({
      code: "OLD25",
      is_active: false,
      current_uses: 1,
      givebutter_discount_code_id: null,
      givebutter_campaign_id: null,
    });
    for (const row of codeRows) {
      expect(row).not.toHaveProperty("user_id");
      expect(row).not.toHaveProperty("promo_code");
      expect(row).not.toHaveProperty("givebutter_active");
    }

    const codeIds = recorded["scholarships:discount_codes"];
    const schRows = writes.find((w) => w.table === "scholarships")?.rows ?? [];
    expect(schRows[0]).toMatchObject({ user_id: "target-a", discount_code_id: codeIds?.get("sch-1") });
    expect(schRows[1]).toMatchObject({ user_id: "target-b", discount_code_id: codeIds?.get("sch-2") });
    expect(schRows[0]).not.toHaveProperty("givebutter_discount_code_id");
  });

  it("warns when a promo code already exists in PlayaOS and its scholarship is left unlinked", async () => {
    const codes = await defaultMapping("discount_codes");
    const { ports } = fakePorts({
      scholarships,
      givebutter_active_tier: [{ tier: "base_dues", campaign_id: 12, item_id: 34 }],
    });
    // discount_codes.code is globally UNIQUE: the second code conflict-ignores.
    ports.writeRows = async (_t, rows) => rows.slice(0, 1).map((r) => String(r.id));
    const result = await runMigration(plan([codes]), "org-a", ports);
    expect(result.tables[0]).toMatchObject({
      status: "done",
      inserted: 1,
      warnings: [expect.stringMatching(/1 scholarship promo code\(s\) already exist/)],
    });
  });

  it("fails rather than create a provider-linked code with no base dues campaign", async () => {
    const codes = await defaultMapping("discount_codes");
    const { ports, writes } = fakePorts({ scholarships, givebutter_active_tier: [] });
    const result = await runMigration(plan([codes]), "org-a", ports);
    expect(result.tables[0]).toMatchObject({ status: "error", error: expect.stringMatching(/base_dues Givebutter/) });
    expect(writes).toEqual([]);
  });
});

it("imports refund events with text provider ids, remapped links, and one row per refund id", async () => {
  const mapping = await defaultMapping("refund_events");
  const { ports, writes, recorded } = fakePorts(
    {
      refund_events: [
        {
          id: "r1",
          givebutter_refund_id: 7001,
          givebutter_transaction_id: 8001,
          amount: 50,
          status: "succeeded",
          refunded_at: "2026-02-01T00:00:00Z",
          payment_id: "pay-src",
          linked_by: "a",
          linked_at: "2026-02-02T00:00:00Z",
          raw_payload: { id: 7001 },
          created_at: "2026-02-01T00:00:00Z",
        },
        {
          id: "r2",
          givebutter_refund_id: 7001,
          givebutter_transaction_id: 8001,
          amount: 50,
          refunded_at: "2026-02-01T00:00:00Z",
          payment_id: null,
          linked_by: null,
          raw_payload: { id: 7001 },
          created_at: "2026-02-03T00:00:00Z",
        },
        {
          id: "r3",
          givebutter_refund_id: 7002,
          givebutter_transaction_id: 8002,
          amount: 10,
          refunded_at: "2026-02-04T00:00:00Z",
          payment_id: "pay-missing",
          linked_by: null,
          raw_payload: { id: 7002 },
          created_at: "2026-02-04T00:00:00Z",
        },
      ],
    },
    { profiles: new Map([["a", "target-a"]]), payments: new Map([["pay-src", "pay-target"]]) },
  );
  const result = await runMigration(plan([PROFILES_SEEDED, mapping]), "org-a", ports);
  const rows = writes[0]?.rows ?? [];
  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatchObject({
    org_id: "org-a",
    givebutter_refund_id: "7001",
    givebutter_transaction_id: "8001",
    payment_id: "pay-target",
    linked_by: "target-a",
    raw_payload: { id: 7001 },
  });
  // An unresolvable payment keeps the refund unlinked rather than dropping it.
  expect(rows[1]).toMatchObject({ givebutter_refund_id: "7002", payment_id: null });
  expect(result.tables[0]?.warnings?.[0]).toMatch(/1 duplicate source refund/);
  // The duplicate is read and skipped under a code, not dropped from the count (22, #2512).
  expect(result.tables[0]).toMatchObject({ read: 3, inserted: 2, skipped: 1, notAttempted: { source_excluded: 1 } });
  expect(recorded.refund_events?.has("r1")).toBe(true);
});

it("moves calendar feed tokens to the side table, keyed on the resolved profile, without re-provisioning", async () => {
  const tokens = await defaultMapping("profile_calendar_feed_tokens");
  const tokenA = "0f8fad5b-d9cb-469f-a165-70867728950e";
  const { ports, writes, recorded, provisionCalls } = fakePorts({
    profiles: [
      { id: "a", email: "a@example.com", calendar_feed_token: tokenA.toUpperCase(), created_at: "2024-01-01" },
      // Shares a's token: the UNIQUE token keeps only the first profile (by source id).
      { id: "b", email: "b@example.com", calendar_feed_token: tokenA },
      { id: "c", email: "c@example.com", calendar_feed_token: null },
      { id: "d", email: "d@example.com", calendar_feed_token: "not-a-uuid" },
    ],
  });
  const result = await runMigration(plan([PROFILES_AUTH_PROVISIONED, tokens]), "org-a", ports);

  // Members are provisioned once, by the profiles mapping only.
  expect(provisionCalls).toHaveLength(1);
  const tokenWrite = writes.find((w) => w.table === "profile_calendar_feed_tokens");
  expect(tokenWrite?.rows).toEqual([{ org_id: "org-a", token: tokenA, profile_id: "prov-a" }]);
  // Never written onto profiles, and recorded under its own map key against the profile key.
  expect(writes.find((w) => w.table === "profiles")?.rows[0]).not.toHaveProperty("calendar_feed_token");
  expect(recorded["profiles:calendar_feed_tokens"]).toEqual(new Map([["a", "prov-a"]]));
  const tokenResult = result.tables.find((t) => t.targetTable === "profile_calendar_feed_tokens");
  expect(tokenResult?.warnings).toEqual([
    expect.stringMatching(/1 calendar feed token\(s\) were not UUIDs/),
    expect.stringMatching(/1 calendar feed token\(s\) were shared/),
  ]);
});

it("skips a calendar feed token whose profile was not imported", async () => {
  const tokens = await defaultMapping("profile_calendar_feed_tokens");
  const { ports, writes } = fakePorts(
    {
      profiles: [
        { id: "a", calendar_feed_token: "0f8fad5b-d9cb-469f-a165-70867728950e" },
        { id: "gone", calendar_feed_token: "7c9e6679-7425-40de-944b-e07fc1f90ae7" },
      ],
    },
    { profiles: new Map([["a", "target-a"]]) },
  );
  await runMigration(plan([PROFILES_SEEDED, tokens]), "org-a", ports);
  expect(writes[0]?.rows).toEqual([
    { org_id: "org-a", token: "0f8fad5b-d9cb-469f-a165-70867728950e", profile_id: "target-a" },
  ]);
});

// 22, round five: the pending check must count exactly the rows the runner writes, for each rule that
// drops source rows on purpose (PENDING_EXCLUSIONS). After a clean run, every importable row is mapped
// (the runner dropped nothing the check would count) and every mapped id is importable (the check
// excludes nothing the runner wrote).
describe("importableSourceRows matches what the runner writes", () => {
  const expectParity = (mapping: TableMapping, rows: SourceRow[], recorded: Map<string, string> | undefined) => {
    const importable = importableSourceRows(mapping, rows).map((row) => String(row.id));
    expect(new Set(importable)).toEqual(new Set(recorded?.keys() ?? []));
    expect(importable.length).toBeLessThan(rows.length);
  };

  it("for the base-dues provider selection", async () => {
    const mapping = await defaultMapping("givebutter_tier_mappings", { campYear: 2026 });
    const rows = [
      { tier: "base_dues", campaign_id: 12, item_id: 34 },
      { tier: "rv_30amp", campaign_id: 56, item_id: 78 },
    ];
    const { ports, recorded } = fakePorts(
      { givebutter_active_tier: rows, fee_tiers: [{ id: "src-base-2026", name: "base", year: 2026 }] },
      { fee_tiers: new Map([["src-base-2026", "target-tier-2026"]]) },
    );
    ports.validateBaseDuesTier = async () => undefined;
    await runMigration(plan([mapping]), "org-a", ports);
    expectParity(mapping, rows, recorded.givebutter_active_tier);
  });

  it("for calendar feed tokens", async () => {
    const tokens = await defaultMapping("profile_calendar_feed_tokens");
    const token = "0f8fad5b-d9cb-469f-a165-70867728950e";
    const rows = [
      { id: "a", email: "a@example.com", calendar_feed_token: token },
      { id: "b", email: "b@example.com", calendar_feed_token: token },
      { id: "c", email: "c@example.com", calendar_feed_token: null },
      { id: "d", email: "d@example.com", calendar_feed_token: "not-a-uuid" },
    ];
    const { ports, recorded } = fakePorts({ profiles: rows });
    await runMigration(plan([PROFILES_AUTH_PROVISIONED, tokens]), "org-a", ports);
    expectParity(tokens, rows, recorded["profiles:calendar_feed_tokens"]);
  });

  it("for duplicate refund ids", async () => {
    const mapping = await defaultMapping("refund_events");
    const refund = (id: string, refundId: number, createdAt: string) => ({
      id,
      givebutter_refund_id: refundId,
      amount: 10,
      refunded_at: createdAt,
      payment_id: null,
      linked_by: null,
      raw_payload: {},
      created_at: createdAt,
    });
    const rows = [
      refund("r2", 7001, "2026-02-03T00:00:00Z"),
      refund("r1", 7001, "2026-02-01T00:00:00Z"),
      refund("r3", 7002, "2026-02-04T00:00:00Z"),
    ];
    const { ports, recorded } = fakePorts({ refund_events: rows });
    await runMigration(plan([mapping]), "org-a", ports);
    expectParity(mapping, rows, recorded.refund_events);
  });
});

it("imports interviewer availability overrides against the imported interviewer", async () => {
  const mapping = await defaultMapping("availability_overrides");
  const { ports, writes } = fakePorts(
    {
      availability_overrides: [
        { id: "o1", interviewer_id: "int-src", override_date: "2026-03-01", override_type: "block" },
        { id: "o2", interviewer_id: "int-gone", override_date: "2026-03-02", override_type: "block" },
      ],
    },
    { interviewers: new Map([["int-src", "int-target"]]) },
  );
  await runMigration(plan([mapping]), "org-a", ports);
  expect(writes[0]?.rows).toHaveLength(1);
  expect(writes[0]?.rows[0]).toMatchObject({ interviewer_id: "int-target", override_type: "block" });
});

it("retains failed email evidence in a terminal status and keeps absent delivery timestamps", async () => {
  const { WAFW_DEFAULT_PLAN } = await import("./wafw-default-mapping");
  const mapping = WAFW_DEFAULT_PLAN.tables.find((table) => table.targetTable === "email_logs");
  if (!mapping) throw new Error("missing email log mapping");
  const { ports, writes } = fakePorts({
    email_logs: [
      {
        id: "log",
        email_type: "welcome",
        subject: "Welcome",
        status: "failed",
        sent_at: null,
        template_id: "bulk_import_welcome",
        template_variables: { firstName: "A" },
        recipient_email: "a@example.com",
        error: "delivery failed",
        retry_count: 2,
        created_at: "2024-01-01T00:00:00Z",
      },
    ],
  });
  await runMigration(plan([mapping]), "org-a", ports);
  // D3: email_retries is the only retry system — a migrated failed send imports terminal, never retryable.
  expect(writes[0]?.rows[0]).toMatchObject({
    status: "legacy_failed",
    sent_at: null,
    template_id: "bulk_import_welcome",
    template_variables: { firstName: "A" },
    error: "delivery failed",
    retry_count: 2,
  });
});

describe("member_camp_years goes through the participation import (playa-0i3qp.11.5.16)", () => {
  const sources = {
    members: [{ id: "m1", auth_user_id: "u1", email: "a@x.co", fee_tier_id: null, year_joined: 2024 }],
    member_camp_years: [{ id: "y1", member_id: "m1", year: 2024 }],
  };

  it("hands the built rows and their source ids to the import, never to writeRows", async () => {
    const { ports, campYearCalls } = fakePorts(sources);
    const direct: string[] = [];
    const writeRows = ports.writeRows;
    ports.writeRows = (t, rows, idMap) => {
      direct.push(t);
      return writeRows(t, rows, idMap);
    };

    await runMigration(plan([PROFILES, MEMBER_CAMP_YEARS]), "org-1", ports);

    expect(direct).not.toContain("member_camp_years");
    expect(campYearCalls).toEqual([
      {
        mapKey: "member_camp_years",
        rows: [{ sourceUuid: "y1", row: expect.objectContaining({ user_id: "u1", org_id: "org-1", year: 2024 }) }],
      },
    ]);
  });

  it("still calls the import with no rows on a rerun, so it can complete a year left open", async () => {
    const { ports, campYearCalls } = fakePorts(sources, { member_camp_years: new Map([["y1", "p-1"]]) });

    const result = await runMigration(plan([PROFILES, MEMBER_CAMP_YEARS]), "org-1", ports);

    expect(campYearCalls).toEqual([{ mapKey: "member_camp_years", rows: [] }]);
    expect(result.tables.find((t) => t.targetTable === "member_camp_years")).toMatchObject({ inserted: 0, skipped: 1 });
  });

  // 22 (#2512): a refusal that can be fixed leaves the table for a re-run; only a closed year is final.
  it("counts a fixable refusal as skipped and leaves the table for a re-run", async () => {
    const { ports } = fakePorts(sources);
    ports.writeCampYearRows = async () => ({ insertedIds: [], refused: 1, closed: 0, warnings: ["2024 refused"] });

    const result = await runMigration(plan([PROFILES, MEMBER_CAMP_YEARS]), "org-1", ports);

    expect(result.tables.find((t) => t.targetTable === "member_camp_years")).toMatchObject({
      status: "incomplete",
      inserted: 0,
      skipped: 1,
      notAttempted: { camp_year_refused: 1 },
      incompleteReasons: ["camp_year_refused"],
      warnings: ["2024 refused"],
    });
  });

  it("counts a closed year's refused rows as final", async () => {
    const { ports } = fakePorts(sources);
    ports.writeCampYearRows = async () => ({ insertedIds: [], refused: 1, closed: 1, warnings: ["2024 refused"] });

    const result = await runMigration(plan([PROFILES, MEMBER_CAMP_YEARS]), "org-1", ports);

    expect(result.tables.find((t) => t.targetTable === "member_camp_years")).toMatchObject({
      status: "done",
      skipped: 1,
      notAttempted: { year_closed: 1 },
    });
  });

  it("fails the table when the participation import is not wired", async () => {
    const { ports } = fakePorts(sources);
    ports.writeCampYearRows = undefined;

    const result = await runMigration(plan([PROFILES, MEMBER_CAMP_YEARS]), "org-1", ports);

    expect(result.tables.find((t) => t.targetTable === "member_camp_years")).toMatchObject({
      status: "error",
      error: "Camp year migration requires the event participation writer",
    });
  });
});

describe("a run killed after a table's write commits (playa-0i3qp.11.115)", () => {
  /**
   * The process dies right after `table`'s write returns. The writer committed the rows and their
   * id-map entries in one transaction, so nothing of that write is left unmapped. Before .11.115 the
   * runner recorded the map in a second transaction here, and a kill between the two duplicated every
   * auto-id row on the re-run.
   */
  const killAfterWrite = (ports: RunnerPorts, table: string): RunnerPorts => ({
    ...ports,
    writeRows: async (t, rows, idMap) => {
      const ids = await ports.writeRows(t, rows, idMap);
      if (t === table) throw new Error("process killed");
      return ids;
    },
    writeYearEventRows: async (t, rows, idMap, guards, years) => {
      const written = await ports.writeYearEventRows?.(t, rows, idMap, guards, years);
      if (t === table) throw new Error("process killed");
      if (!written) throw new Error("no year-event writer");
      return written;
    },
  });

  /** Runs once with the kill, then again against the same target, and returns each run's writes. */
  async function killThenRerun(sources: Record<string, SourceRow[]>, tables: TableMapping[], table: string) {
    const first = fakePorts(sources);
    await runMigration(plan(tables), "org-1", killAfterWrite(first.ports, table));
    const second = fakePorts(sources, first.recorded);
    await runMigration(plan(tables), "org-1", second.ports);
    const rowsOf = (writes: { table: string; rows: TargetRow[] }[]) =>
      writes.filter((w) => w.table === table).flatMap((w) => w.rows);
    return { firstRun: rowsOf(first.writes), rerun: rowsOf(second.writes) };
  }

  it("does not duplicate a plain auto-id table", async () => {
    const DATES: TableMapping = {
      sourceTable: "important_dates",
      targetTable: "important_dates",
      enabled: true,
      idStrategy: { kind: "auto" },
      columns: [{ kind: "org_id", targetColumn: "org_id" }],
      fkRemaps: [],
    };
    const { firstRun, rerun } = await killThenRerun(
      { important_dates: [{ id: "d1" }, { id: "d2" }] },
      [DATES],
      "important_dates",
    );

    expect(firstRun).toHaveLength(2);
    expect(rerun).toHaveLength(0);
  });

  it("does not duplicate a year-event table", async () => {
    const SHIFTS: TableMapping = {
      sourceTable: "shifts",
      targetTable: "shifts",
      enabled: true,
      idStrategy: { kind: "auto" },
      columns: [
        { kind: "org_id", targetColumn: "org_id" },
        { kind: "copy", sourceColumn: "year", targetColumn: "year" },
      ],
      fkRemaps: [],
    };
    const { firstRun, rerun } = await killThenRerun({ shifts: [{ id: "s1", year: 2072 }] }, [SHIFTS], "shifts");

    expect(firstRun).toHaveLength(1);
    expect(rerun).toHaveLength(0);
  });

  it("does not duplicate a fan-out", async () => {
    const { firstRun, rerun } = await killThenRerun(
      { members: [{ id: "m1", auth_user_id: "u1", email: "a@x.co", fee_tier_id: "ft1", year_joined: 2024 }] },
      [PROFILES],
      "fee_assignments",
    );

    expect(firstRun).toHaveLength(1);
    expect(rerun).toHaveLength(0);
  });
});

// #2512 cross-run key ownership: the preflight reads what earlier imports bound before any write.
describe("key bindings preflight", () => {
  const codes = (key: string): TableMapping => ({
    sourceTable: "discount_codes",
    targetTable: "discount_codes",
    enabled: true,
    idStrategy: { kind: "auto" },
    idMapKey: key,
    columns: [{ kind: "copy", sourceColumn: "code", targetColumn: "code" }],
    fkRemaps: [],
  });
  const source = { discount_codes: [{ id: "c1", code: "CAMP" }] };

  it("refuses a key an earlier run bound to another table, before anything is written", async () => {
    const { ports, writes } = fakePorts(source, {
      [KEY_TABLE_KEY]: new Map([["K", tableBindingId("bike_types")]]),
    });

    await expect(runMigration(plan([codes("K")]), "org-1", ports)).rejects.toMatchObject({ reason: "key_conflict" });
    expect(writes).toEqual([]);
  });

  it("refuses an unbound non-default key that already holds rows", async () => {
    const { ports, writes } = fakePorts(source, { K: new Map([["src-1", "tgt-1"]]) });

    await expect(runMigration(plan([codes("K")]), "org-1", ports)).rejects.toMatchObject({ reason: "key_conflict" });
    expect(writes).toEqual([]);
  });

  it("runs a fresh key and a key bound to the table that writes it", async () => {
    const fresh = fakePorts(source);
    const bound = fakePorts(source, { [KEY_TABLE_KEY]: new Map([["K", tableBindingId("discount_codes")]]) });

    await expect(runMigration(plan([codes("K")]), "org-1", fresh.ports)).resolves.toBeDefined();
    await expect(runMigration(plan([codes("K")]), "org-1", bound.ports)).resolves.toBeDefined();
  });
});

describe("the member map key (#2512)", () => {
  // An earlier run wrote bike types under the key "members", keeping each id from a source column
  // that named a real profile, so "members" holds chosen profile ids and is bound to bike_types.
  const CHOSEN = "real-profile-of-someone-else";
  const poisoned = (): Record<string, Map<string, string>> => ({
    members: new Map([["m1", CHOSEN]]),
    [KEY_TABLE_KEY]: new Map([["members", tableBindingId("bike_types")]]),
  });
  const campYearSource = { member_camp_years: [{ id: "cy1", member_id: "m1", year: 2024 }] };
  const userIds = (writes: { table: string; rows: TargetRow[] }[]) =>
    writes.flatMap((w) => w.rows.map((r) => r.user_id)).filter((id) => id !== undefined);

  it("resolves members through the profiles mapping's own key, not the key its source table names", async () => {
    const { ports, writes } = fakePorts({ ...campYearSource, members: [] }, poisoned());

    const result = await runMigration(plan([{ ...PROFILES, idMapKey: "P" }, MEMBER_CAMP_YEARS]), "org-1", ports);

    expect(userIds(writes)).not.toContain(CHOSEN);
    expect(result.tables.find((t) => t.targetTable === "member_camp_years")).toMatchObject({
      inserted: 0,
      notAttempted: { fk_unresolved: 1 },
    });
  });

  it("refuses a disabled profiles mapping whose key names another table's rows, before anything is written", async () => {
    const { ports, writes } = fakePorts(campYearSource, poisoned());

    await expect(
      runMigration(plan([{ ...PROFILES, enabled: false }, MEMBER_CAMP_YEARS]), "org-1", ports),
    ).rejects.toMatchObject({ reason: "key_conflict" });
    expect(writes).toEqual([]);
  });

  it("refuses two profiles mappings, the first disabled, before anything is written", async () => {
    const { ports, writes } = fakePorts({ ...campYearSource, people: [] }, poisoned());
    const people: TableMapping = { ...PROFILES, sourceTable: "people", fanouts: [] };

    await expect(
      runMigration(plan([{ ...PROFILES, enabled: false }, people, MEMBER_CAMP_YEARS]), "org-1", ports),
    ).rejects.toMatchObject({ reason: "key_conflict" });
    expect(writes).toEqual([]);
  });

  it("resolves through a disabled profiles mapping's key an earlier import bound to profiles", async () => {
    const { ports, writes } = fakePorts(campYearSource, priorMembers());

    await runMigration(plan([{ ...PROFILES, enabled: false }, MEMBER_CAMP_YEARS]), "org-1", ports);

    expect(userIds(writes)).toEqual(["u1"]);
  });

  describe("a plan that maps no profiles", () => {
    it("resolves members through the default profiles key, which names profiles", async () => {
      const { ports, writes } = fakePorts(campYearSource, { profiles: new Map([["m1", "u-default"]]) });

      await runMigration(plan([MEMBER_CAMP_YEARS]), "org-1", ports);

      expect(userIds(writes)).toEqual(["u-default"]);
    });

    it("resolves nothing after a custom-keyed import: no member is guessed from another key", async () => {
      // The earlier import wrote its profiles under "members", bound to profiles; "profiles" is empty.
      const { ports, writes } = fakePorts(campYearSource, priorMembers());

      const result = await runMigration(plan([MEMBER_CAMP_YEARS]), "org-1", ports);

      expect(writes).toEqual([]);
      expect(result.tables.find((t) => t.targetTable === "member_camp_years")).toMatchObject({
        inserted: 0,
        notAttempted: { fk_unresolved: 1 },
      });
    });
  });
});
