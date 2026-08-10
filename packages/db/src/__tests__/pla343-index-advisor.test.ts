/**
 * PLA-343 — structural coverage for the index_advisor migration + runbook.
 * Asserts the shipped migration enables the extension and documents the
 * composite indexes that implement advisor recommendations (org-leading form).
 */

import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { join } from "node:path";

// packages/db/src/__tests__ → four levels up to monorepo root
const REPO_ROOT = join(__dirname, "../../../..");
const MIGRATION = join(REPO_ROOT, "supabase/migrations/20260810040000_pla343_index_advisor.sql");
const RUNBOOK = join(REPO_ROOT, "docs/runbooks/index-advisor.md");

describe("PLA-343 index_advisor migration", () => {
  const sql = readFileSync(MIGRATION, "utf8");

  it("enables hypopg and index_advisor", () => {
    expect(sql).toMatch(/CREATE EXTENSION IF NOT EXISTS hypopg\s*;/i);
    expect(sql).toMatch(/CREATE EXTENSION IF NOT EXISTS index_advisor\s*;/i);
  });

  it("creates the four documented composite indexes with IF NOT EXISTS", () => {
    for (const name of [
      "idx_profiles_org_status_created_at",
      "idx_applications_org_year_status_created",
      "idx_shifts_org_year_date",
      "idx_shift_signups_org_user",
    ]) {
      expect(sql).toContain(`CREATE INDEX IF NOT EXISTS ${name}`);
    }
  });

  it("documents which query each index optimizes", () => {
    expect(sql).toMatch(/member list|admin directory/i);
    expect(sql).toMatch(/application inbox/i);
    expect(sql).toMatch(/season shift calendar/i);
    expect(sql).toMatch(/member'?s own signups|member shift/i);
  });

  it("ships an org-leading profiles composite (not bare created_at)", () => {
    expect(sql).toMatch(/idx_profiles_org_status_created_at\s+ON public\.profiles \(org_id, status, created_at DESC\)/);
    // Bare global created_at would be the raw advisor form — we reject that.
    expect(sql).not.toMatch(/CREATE INDEX[^;]+ON public\.profiles \(created_at\)/i);
  });
});

describe("PLA-343 index_advisor runbook", () => {
  const md = readFileSync(RUNBOOK, "utf8");

  it("documents the select-from-index_advisor usage pattern", () => {
    expect(md).toContain("index_advisor");
    expect(md).toContain("pg_stat_statements");
    expect(md).toMatch(/SELECT \*\s*\nFROM index_advisor/i);
  });

  it("lists the tenant-shaped query rotation", () => {
    expect(md).toMatch(/org_id \+ status ORDER BY created_at/i);
    expect(md).toMatch(/shift_signups/i);
  });
});
