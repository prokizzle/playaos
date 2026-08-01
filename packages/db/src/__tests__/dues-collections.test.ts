import { describe, expect, it } from "vitest";

import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const MIGRATION_RELATIVE = "supabase/migrations/20260801000000_pla999_dues_collections.sql";

function resolveMigrationPath(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i += 1) {
    const candidate = resolve(dir, MIGRATION_RELATIVE);
    if (existsSync(candidate)) return candidate;
    dir = dirname(dir);
  }
  throw new Error(`Could not locate ${MIGRATION_RELATIVE} from ${process.cwd()}`);
}

const sql = readFileSync(resolveMigrationPath(), "utf8");

describe("PLA-999 dues_collections migration", () => {
  it("creates the table that Drizzle and createDuesCollection already assume", () => {
    expect(sql).toMatch(/create table public\.dues_collections/i);
    expect(sql).toMatch(/camp_year integer not null/i);
    expect(sql).toMatch(/crowded_collection_id text/i);
    expect(sql).toMatch(/dues_collections_status_check/i);
  });

  it("enables RLS with org-scoped policies", () => {
    expect(sql).toMatch(/alter table public\.dues_collections enable row level security/i);
    expect(sql).toMatch(/create policy dues_collections_select/i);
    expect(sql).toMatch(/org_id = public\.current_org_id\(\)/i);
  });

  it("wires payments.dues_collection_id to the new table", () => {
    expect(sql).toMatch(/payments_dues_collection_id_fkey/i);
    expect(sql).toMatch(/references public\.dues_collections \(id\)/i);
  });
});
