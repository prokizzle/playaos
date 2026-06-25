import { describe, expect, it } from "vitest";

import type { MappingPlan, TableMapping } from "./migration-mapping-types";
import { type RunnerPorts, runMigration, type SourceRow, type TargetRow } from "./migration-runner";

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

function plan(tables: TableMapping[]): MappingPlan {
  return { version: 1, sourceProfile: "wafw", unmappedSourcePolicy: "warn", tables };
}

function fakePorts(sources: Record<string, SourceRow[]>, seeded: Record<string, Map<string, string>> = {}) {
  const writes: { table: string; rows: TargetRow[] }[] = [];
  const recorded: Record<string, Map<string, string>> = { ...seeded };
  const ports: RunnerPorts = {
    readSource: async (t) => sources[t] ?? [],
    writeRows: async (t, rows) => {
      writes.push({ table: t, rows });
      return rows.length;
    },
    recordMappings: async (t, entries) => {
      const m = recorded[t] ?? new Map();
      for (const e of entries) m.set(e.sourceUuid, e.targetId);
      recorded[t] = m;
    },
    loadLookup: async (t) => recorded[t] ?? new Map(),
  };
  return { ports, writes, recorded };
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
});
