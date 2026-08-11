import { describe, expect, it } from "vitest";

import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const MIGRATION_RELATIVE = "supabase/migrations/20260805110000_headcount_attending_confirmed_dates.sql";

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

/**
 * PR #1747 / PLA headcount fix: attending members with unknown travel dates must
 * not inflate every day of camp. Static audit keeps the SQL from drifting back to
 * `(arrival IS NULL OR …) AND (departure IS NULL OR …)`.
 */
describe("headcount attending confirmed dates migration", () => {
  it("includes super_admin in camp headcount roles", () => {
    expect(migrationSql).toMatch(/'super_admin'::text/i);
  });

  it("requires both travel dates before counting a member present", () => {
    expect(migrationSql).toMatch(/cy\.arrival_date IS NOT NULL/i);
    expect(migrationSql).toMatch(/cy\.departure_date IS NOT NULL/i);
    expect(migrationSql).toMatch(/cy\.arrival_date <= d\.date_value/i);
    expect(migrationSql).toMatch(/cy\.departure_date >= d\.date_value/i);
  });

  it("does not treat NULL travel dates as present every day", () => {
    expect(migrationSql).not.toMatch(/arrival_date IS NULL OR/i);
    expect(migrationSql).not.toMatch(/departure_date IS NULL OR/i);
  });

  it("scopes kitchen ingredient needs to the active camp year", () => {
    expect(migrationSql).toMatch(/active_cy\.status = 'active'::text/i);
    expect(migrationSql).toMatch(/m\.year = active_cy\.year/i);
    const sqlWithoutComments = migrationSql.replace(/--[^\n]*/g, "");
    expect(sqlWithoutComments).not.toMatch(/CURRENT_DATE/i);
  });
});
