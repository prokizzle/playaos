import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(__dirname, "../../../..");

describe("PLA-349 pg_partman", () => {
  it("creates extension in partman schema", () => {
    const sql = readFileSync(join(ROOT, "supabase/migrations/20260810100000_pla349_pg_partman.sql"), "utf8");
    expect(sql).toMatch(/CREATE EXTENSION IF NOT EXISTS pg_partman/i);
    expect(sql).toMatch(/SCHEMA partman/i);
  });

  it("runbook includes size monitoring query", () => {
    const md = readFileSync(join(ROOT, "docs/runbooks/pg-partman.md"), "utf8");
    expect(md).toMatch(/pg_stat_user_tables/i);
    expect(md).toMatch(/500k|1M/i);
  });
});
