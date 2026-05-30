import { getTableColumns, getTableName } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { addOns, commitments, feeTiers, memberAddOns, memberCommitments } from "./schema/schema";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const MIGRATION_RELATIVE = "supabase/migrations/20260530184716_pla_675_eligibility_engine.sql";

function resolveMigrationPath(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i += 1) {
    const candidate = resolve(dir, MIGRATION_RELATIVE);
    if (existsSync(candidate)) {
      return candidate;
    }
    dir = dirname(dir);
  }
  throw new Error(`Could not locate ${MIGRATION_RELATIVE} from ${process.cwd()}`);
}

const migrationSql = readFileSync(resolveMigrationPath(), "utf8");

describe("PLA-675 tier-eligibility schema", () => {
  it("feeTiers gains eligibilityRules jsonb column", () => {
    const columns = Object.keys(getTableColumns(feeTiers));
    expect(columns).toContain("eligibilityRules");
    expect(migrationSql).toMatch(/add column if not exists eligibility_rules jsonb not null default '\[\]'::jsonb/i);
  });

  it("commitments table shape", () => {
    expect(getTableName(commitments)).toBe("commitments");
    const columns = Object.keys(getTableColumns(commitments));
    expect(columns).toEqual(
      expect.arrayContaining([
        "id",
        "orgId",
        "name",
        "displayName",
        "description",
        "dataType",
        "minValue",
        "maxValue",
        "defaultValue",
        "year",
        "isActive",
        "createdAt",
        "updatedAt",
      ]),
    );
  });

  it("memberCommitments table shape", () => {
    expect(getTableName(memberCommitments)).toBe("member_commitments");
    const columns = Object.keys(getTableColumns(memberCommitments));
    expect(columns).toEqual(
      expect.arrayContaining(["id", "orgId", "memberId", "commitmentId", "value", "year", "createdAt", "updatedAt"]),
    );
  });

  it("addOns table shape", () => {
    expect(getTableName(addOns)).toBe("add_ons");
    const columns = Object.keys(getTableColumns(addOns));
    expect(columns).toEqual(
      expect.arrayContaining([
        "id",
        "orgId",
        "name",
        "displayName",
        "description",
        "amount",
        "purchaseMethod",
        "externalRef",
        "countsForTierEligibility",
        "year",
        "isActive",
        "createdAt",
        "updatedAt",
      ]),
    );
  });

  it("memberAddOns table shape", () => {
    expect(getTableName(memberAddOns)).toBe("member_add_ons");
    const columns = Object.keys(getTableColumns(memberAddOns));
    expect(columns).toEqual(
      expect.arrayContaining([
        "id",
        "orgId",
        "memberId",
        "addOnId",
        "status",
        "purchasedAt",
        "refundedAt",
        "externalTransactionRef",
        "source",
        "attestedBy",
        "year",
        "createdAt",
        "updatedAt",
      ]),
    );
  });

  it.each([
    ["commitments", "commitments_select_org"],
    ["member_commitments", "member_commitments_select_org"],
    ["add_ons", "add_ons_select_org"],
    ["member_add_ons", "member_add_ons_select_org"],
  ])("table %s enables RLS with %s org-scoped select policy", (table, policy) => {
    expect(migrationSql).toMatch(new RegExp(`alter table public\\.${table} enable row level security`, "i"));
    // Match the policy block by name and assert its `using` clause is scoped to
    // public.current_org_id(). The non-greedy `[\s\S]*?` lets the regex span
    // the `for select to authenticated` line between the policy name and `using`.
    const policyBlock = new RegExp(
      `create policy ${policy} on public\\.${table}[\\s\\S]*?using \\(org_id = public\\.current_org_id\\(\\)\\)`,
      "i",
    );
    expect(migrationSql).toMatch(policyBlock);
  });

  it("member instance tables use composite FKs to enforce cross-org integrity", () => {
    expect(migrationSql).toMatch(/unique \(id, org_id\)[\s\S]*?create index if not exists commitments_org_year_idx/i);
    expect(migrationSql).toMatch(
      /foreign key \(commitment_id, org_id\)\s+references public\.commitments \(id, org_id\)/i,
    );
    expect(migrationSql).toMatch(/foreign key \(add_on_id, org_id\)\s+references public\.add_ons \(id, org_id\)/i);
  });

  it("commitments.data_type and add_ons.purchase_method enforce enum-style CHECK", () => {
    expect(migrationSql).toMatch(/check \(data_type in \('integer', 'boolean'\)\)/i);
    expect(migrationSql).toMatch(/check \(purchase_method in \('givebutter', 'crowded', 'none'\)\)/i);
    expect(migrationSql).toMatch(/check \(status in \('pending', 'purchased', 'refunded'\)\)/i);
    expect(migrationSql).toMatch(/check \(source in \('webhook', 'admin_attestation'\)\)/i);
  });
});
