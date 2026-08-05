import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

// Relative import on purpose: the "@playa-os/db/schema" specifier resolves to dist/ at runtime,
// so a stale build would let this suite assert against the old constraint and still pass.
import { kitchenDailyNotes } from "./schema/kitchen";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const MIGRATION_RELATIVE = "supabase/migrations/20260805033100_kitchen_daily_notes_org_scoped_unique.sql";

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

// Asserts both halves so drift in either direction fails: `pnpm db:pull` writes straight back into
// packages/db/src/schema (see packages/db/drizzle.config.ts `out`), so a pull run against a database
// that predates this migration would silently revert the declaration below (PLA-1024).
describe("PLA-1024 kitchen_daily_notes org-scoped uniqueness", () => {
  it("declares the unique constraint scoped to the org", () => {
    const { uniqueConstraints } = getTableConfig(kitchenDailyNotes);

    expect(uniqueConstraints).toHaveLength(1);
    expect(uniqueConstraints[0].name).toBe("kitchen_daily_notes_org_id_year_date_key");
    expect(uniqueConstraints[0].columns.map((column) => column.name)).toEqual(["org_id", "year", "date"]);
  });

  it("migrates the constraint from the global (year, date) shape", () => {
    expect(migrationSql).toMatch(/drop constraint if exists kitchen_daily_notes_year_date_key/i);
    expect(migrationSql).toMatch(
      /add constraint kitchen_daily_notes_org_id_year_date_key\s+unique \(org_id, year, date\)/i,
    );
  });
});
