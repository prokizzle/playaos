/**
 * Content-assertion tests for PLA-235's dues-summary migration.
 *
 * Real integration testing of Postgres views requires running a live DB
 * which the rest of this repo's test suite doesn't depend on. As a
 * lightweight regression guard, these tests read the migration file and
 * assert the SQL contains the contracts the view depends on. The PR's
 * smoke-test transcript (run locally during review) is the behavioral
 * proof; this is the "don't silently regress this" tripwire.
 */

import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const MIGRATION_PATH = resolve(
  __dirname,
  "../../../../supabase/migrations/20260501223333_fix_dues_summary_refunds_and_seed_tiers.sql",
);
const sql = readFileSync(MIGRATION_PATH, "utf8");

describe("PLA-235 migration — refund filter on dues_summary + member_dues_status", () => {
  it("clean_dues_payments CTE filters on payments.refunded_at IS NULL", () => {
    expect(sql).toContain("pay.refunded_at IS NULL");
  });

  it("clean_dues_payments CTE filters on dp.refunded = false", () => {
    expect(sql).toMatch(/dp\.refunded\s*=\s*false/);
  });

  it("clean_dues_payments CTE only allows succeeded payments", () => {
    expect(sql).toMatch(/pay\.payment_status\s*=\s*'succeeded'/);
  });

  it("dues_summary view exists and uses LEFT JOIN clean_dues_payments to keep 0-payment tiers visible", () => {
    expect(sql).toContain('CREATE VIEW "public"."dues_summary"');
    expect(sql).toContain("LEFT JOIN clean_dues_payments");
  });

  it("member_dues_status view's 5 subqueries each have the FULL refund-aware predicate", () => {
    expect(sql).toContain('CREATE VIEW "public"."member_dues_status"');
    // Slice the SQL to JUST the member_dues_status view body so a stray
    // occurrence elsewhere (e.g., in clean_dues_payments) can't satisfy the
    // count if a subquery's filter goes missing. The view is paid_base,
    // paid_rv, rv_type, total_paid, total_donations — 5 subqueries.
    const start = sql.indexOf('CREATE VIEW "public"."member_dues_status"');
    const end = sql.indexOf("FROM profiles p", start);
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    const slice = sql.slice(start, end);
    // Assert all three predicate clauses appear exactly 5 times each — locks
    // the full conjunction (succeeded AND not refunded-on-payments AND not
    // refunded-on-dues_payments) per subquery, not just the headline filter.
    expect(slice.match(/pay\.payment_status = 'succeeded'/g)?.length ?? 0).toBe(5);
    expect(slice.match(/pay\.refunded_at IS NULL/g)?.length ?? 0).toBe(5);
    expect(slice.match(/dp\.refunded = false/g)?.length ?? 0).toBe(5);
  });
});

describe("PLA-235 migration — fee_tiers constraint + canonical seed", () => {
  it("rebuilds fee_tiers UNIQUE constraint to (org_id, name, year)", () => {
    expect(sql).toContain('DROP CONSTRAINT IF EXISTS "fee_tiers_name_year_key"');
    expect(sql).toContain('ADD CONSTRAINT "fee_tiers_org_name_year_key" UNIQUE ("org_id", "name", "year")');
  });

  it("seeds the four canonical tier names with their display labels", () => {
    expect(sql).toMatch(/'base',\s*'Base Dues'/);
    expect(sql).toMatch(/'standard',\s*'Standard Dues'/);
    expect(sql).toMatch(/'supporter',\s*'Supporter Dues'/);
    expect(sql).toMatch(/'patron',\s*'Patron Dues'/);
  });

  it("seed step uses ON CONFLICT DO NOTHING so existing rows are untouched", () => {
    expect(sql).toContain("ON CONFLICT (org_id, name, year) DO NOTHING");
  });

  it("seed step only fires for (org, year) tuples that already have at least one fee_tier", () => {
    // The DISTINCT subquery is what scopes the cross-join; without it the seed
    // would try to apply across every org × year combination in the universe.
    expect(sql).toMatch(/SELECT DISTINCT\s+org_id,\s+year\s+FROM\s+fee_tiers/);
  });

  it("seeded rows default to is_active = true so they appear in dues_summary", () => {
    // The view filters WHERE ft.is_active = true; a false default would make
    // seeding a no-op for the summary's purposes.
    expect(sql).toMatch(/0::numeric,\s*existing\.year,\s*true,/);
  });
});
