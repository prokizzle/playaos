/**
 * Content-assertion tests for PLA-418's member_dues_status year-derivation migration.
 *
 * The view previously used EXTRACT(year FROM now()) which ties the year filter to
 * the server clock. This is wrong at year boundaries: a UTC timestamp near
 * midnight Jan 1 can read as the prior year on a west-coast-offset server.
 *
 * The fix replaces every EXTRACT(year FROM now()) with a LATERAL join on camp_years
 * (status = 'active') so the year is sourced from the org's configured camp year.
 *
 * Like dues-summary-migration.test.ts, this is a lightweight "don't silently regress"
 * tripwire; live behavioral testing requires a real DB (see PLA-416).
 */

import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const MIGRATION_PATH = resolve(
  __dirname,
  "../../../../supabase/migrations/20260509080000_fix_member_dues_status_year_from_camp_years.sql",
);
const sql = readFileSync(MIGRATION_PATH, "utf8");

// Slice to just the view body so assertions aren't satisfied by comments or preamble.
const viewStart = sql.indexOf('CREATE VIEW "public"."member_dues_status"');
const viewEnd = sql.indexOf("GRANT ALL", viewStart);
if (viewStart === -1 || viewEnd === -1 || viewEnd <= viewStart) {
  throw new Error(`Migration sentinel markers not found: viewStart=${viewStart}, viewEnd=${viewEnd}`);
}
const viewBody = sql.slice(viewStart, viewEnd);

describe("PLA-418 migration — member_dues_status year from camp_years", () => {
  it("drops and recreates the view", () => {
    expect(sql).toContain('DROP VIEW IF EXISTS "public"."member_dues_status"');
    expect(sql).toContain('CREATE VIEW "public"."member_dues_status"');
  });

  it("uses LATERAL join on camp_years with status = 'active' for the year", () => {
    expect(viewBody).toContain("LEFT JOIN LATERAL");
    expect(viewBody).toContain("camp_years c");
    expect(viewBody).toContain("c.status = 'active'");
    expect(viewBody).toContain("ORDER BY c.year DESC");
  });

  it("does NOT reference EXTRACT(year FROM now()) anywhere in the view", () => {
    // This is the core contract: the server clock must not appear.
    expect(viewBody).not.toContain("EXTRACT(year FROM now())");
  });

  it("all 7 year comparisons reference cy.year instead of the server clock", () => {
    // 5 dues subqueries (base, rv, rv_type, total_paid, total_donations) +
    // 2 shelters subqueries (owns_rv_shelter, rv_amperage) = 7 total.
    const matches = viewBody.match(/dp\.year = cy\.year|s\.year = cy\.year/g);
    expect(matches?.length ?? 0).toBe(7);
  });

  it("selects cy.year as the year column (not a server-clock expression)", () => {
    expect(viewBody).toContain("cy.year,");
  });

  it("preserves the full refund-aware predicate in all 5 dues subqueries", () => {
    // Slice to just the dues subqueries (before shelters).
    const duesEnd = viewBody.indexOf("owns_rv_shelter");
    expect(duesEnd).toBeGreaterThan(0);
    const duesSlice = viewBody.slice(0, duesEnd);
    expect(duesSlice.match(/pay\.payment_status = 'succeeded'/g)?.length ?? 0).toBe(5);
    expect(duesSlice.match(/pay\.refunded_at IS NULL/g)?.length ?? 0).toBe(5);
    expect(duesSlice.match(/dp\.refunded = false/g)?.length ?? 0).toBe(5);
  });

  it("scopes dues_payments and payments joins by org_id in all 5 dues subqueries", () => {
    // CLAUDE.md: "Scope JOIN conditions to orgId, not just the WHERE clause."
    // All 5 dues subqueries must have both dp.org_id = p.org_id AND pay.org_id on the JOIN.
    const duesEnd = viewBody.indexOf("owns_rv_shelter");
    expect(duesEnd).toBeGreaterThan(0);
    const duesSlice = viewBody.slice(0, duesEnd);
    expect(duesSlice.match(/dp\.org_id = p\.org_id/g)?.length ?? 0).toBe(5);
    expect(duesSlice.match(/pay\.org_id = p\.org_id/g)?.length ?? 0).toBe(5);
  });

  it("scopes shelters subqueries by org_id", () => {
    // Both owns_rv_shelter and rv_amperage must include s.org_id = p.org_id.
    // Count s.org_id in the full view body (distinct from dp.org_id used by dues).
    expect(viewBody.match(/s\.org_id = p\.org_id/g)?.length ?? 0).toBe(2);
  });

  it("restores grants after DROP VIEW", () => {
    expect(sql).toContain(
      'GRANT ALL ON TABLE "public"."member_dues_status" TO "anon", "authenticated", "service_role"',
    );
  });
});
