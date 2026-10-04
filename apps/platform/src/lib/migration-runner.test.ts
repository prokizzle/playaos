import { describe, expect, it } from "vitest";

import type { MappingPlan, TableMapping } from "./migration-mapping-types";
import {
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
      columns: [
        { kind: "org_id", targetColumn: "org_id" },
        { kind: "copy", sourceColumn: "fee_tier_id", targetColumn: "fee_tier_id" },
      ],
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

function fakePorts(
  sources: Record<string, SourceRow[]>,
  seeded: Record<string, Map<string, string>> = {},
  provision: (members: OrphanMember[]) => Map<string, string> = provisionAll,
) {
  const writes: { table: string; rows: TargetRow[] }[] = [];
  const recorded: Record<string, Map<string, string>> = { ...seeded };
  const provisionCalls: OrphanMember[][] = [];
  const ports: RunnerPorts = {
    readSource: async (t) => sources[t] ?? [],
    writeRows: async (t, rows) => {
      writes.push({ table: t, rows });
      // Fake DB: every row inserts cleanly, so return each row's id.
      return rows.map((r) => String(r.id));
    },
    recordMappings: async (t, entries) => {
      const m = recorded[t] ?? new Map();
      for (const e of entries) m.set(e.sourceUuid, e.targetId);
      recorded[t] = m;
    },
    loadLookup: async (t) => recorded[t] ?? new Map(),
    provisionAuthUsers: async (members) => {
      provisionCalls.push(members);
      return provision(members);
    },
  };
  return { ports, writes, recorded, provisionCalls };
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
    expect(feeRow).toMatchObject({ user_id: "u1", org_id: "org-1", fee_tier_id: "ft1", year: 2024 });

    const camp = writes.find((w) => w.table === "member_camp_years")?.rows[0];
    expect(camp).toMatchObject({ user_id: "u1", org_id: "org-1", year: 2024 });

    expect(result.tables.find((t) => t.targetTable === "member_camp_years")).toMatchObject({
      read: 1,
      inserted: 1,
      skipped: 0,
    });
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
      { members: new Map([["m1", "u1"]]) },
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
      { members: new Map([["m1", "u1"]]) },
    );

    await runMigration(plan([PROFILES]), "org-1", ports);

    // Main profile row is skipped (already imported)…
    expect(writes.find((w) => w.table === "profiles")).toBeUndefined();
    // …but the missing fee_assignments fan-out is regenerated for the existing member.
    const fee = writes.find((w) => w.table === "fee_assignments")?.rows[0];
    expect(fee).toMatchObject({ user_id: "u1", fee_tier_id: "ft1", year: 2024 });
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
      { members: new Map([["m1", "u1"]]) },
    );

    const result = await runMigration(plan([PROFILES, MEMBER_CAMP_YEARS]), "org-1", ports, {
      only: new Set(["member_camp_years"]),
    });

    expect(result.tables.map((t) => t.targetTable)).toEqual(["member_camp_years"]);
    expect(result.tables[0]).toMatchObject({ inserted: 1, status: "done" });
    expect(writes.some((w) => w.table === "profiles")).toBe(false);
  });

  it("records id-map entries only for rows the DB actually inserted (conflict-ignored rows are not mapped)", async () => {
    const { ports, recorded } = fakePorts({
      members: [
        { id: "m1", auth_user_id: "u1", email: "a@x.co" },
        { id: "m2", auth_user_id: "u2", email: "b@x.co" },
      ],
    });
    // u2's target row already exists (PK conflict) → only u1 is actually inserted.
    const writeRows = ports.writeRows;
    ports.writeRows = async (t, rows) => {
      await writeRows(t, rows);
      return rows.map((r) => String(r.id)).filter((id) => id !== "u2");
    };

    const result = await runMigration(plan([PROFILES]), "org-1", ports);

    expect(result.tables[0]).toMatchObject({ read: 2, inserted: 1 });
    // u1 is recorded; u2 is NOT — so a re-run re-attempts it instead of skipping it forever.
    expect(recorded.members?.get("m1")).toBe("u1");
    expect(recorded.members?.has("m2")).toBe(false);
  });

  it("drops a child of a member whose profile was conflict-ignored, instead of linking a pre-existing profile", async () => {
    const { ports, writes } = fakePorts({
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
    const writeRows = ports.writeRows;
    ports.writeRows = async (t, rows) => (await writeRows(t, rows)).filter((id) => id !== "u2");

    const result = await runMigration(plan([PROFILES, MEMBER_CAMP_YEARS]), "org-1", ports);

    // m2 was dropped from the member lookup, so its child resolves to nothing and is skip_row-dropped;
    // only m1's child is written, pointing at the profile we actually created.
    const camp = writes.find((w) => w.table === "member_camp_years");
    expect(camp?.rows.map((r) => r.user_id)).toEqual(["u1"]);
    expect(result.tables.find((t) => t.targetTable === "member_camp_years")).toMatchObject({ inserted: 1, skipped: 1 });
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
      { dues_payments: [{ id: "d1", payment_id: "pay1" }] },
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

  it("errors the table when a table_id remap omits mapKey (fail fast, no silent skip)", async () => {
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
    const { ports } = fakePorts({ dues_payments: [{ id: "d1", payment_id: "p1" }] });

    const result = await runMigration(plan([BAD]), "org-1", ports);

    expect(result.tables.find((t) => t.targetTable === "dues_payments")).toMatchObject({ status: "error" });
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
