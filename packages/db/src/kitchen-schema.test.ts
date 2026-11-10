import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { kitchenDailyNotes } from "./schema/kitchen";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const MIGRATION_RELATIVE = "supabase/migrations/20261030040000_scope_preparation_records_to_events.sql";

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
// packages/db/src/schema, so a pull run against a database predating event-scoped uniqueness must not
// silently revert the two legacy/event identities below.
describe("kitchen_daily_notes event-aware uniqueness", () => {
  it("declares separate legacy and event unique indexes", () => {
    const { indexes } = getTableConfig(kitchenDailyNotes);
    const uniqueIndexes = indexes.filter(({ config }) => config.unique);

    expect(uniqueIndexes.map(({ config }) => config.name)).toEqual([
      "kitchen_daily_notes_legacy_org_year_date_key",
      "kitchen_daily_notes_event_date_key",
    ]);
    expect(
      uniqueIndexes.map(({ config }) => config.columns.map((column) => ("name" in column ? column.name : undefined))),
    ).toEqual([
      ["org_id", "year", "date"],
      ["org_id", "event_id", "date"],
    ]);
  });

  it("replaces annual uniqueness with event-sensitive predicates", () => {
    expect(migrationSql).toMatch(/drop constraint kitchen_daily_notes_org_id_year_date_key/i);
    expect(migrationSql).toMatch(
      /create unique index kitchen_daily_notes_legacy_org_year_date_key\s+on public\.kitchen_daily_notes \(org_id, year, date\) where event_id is null/i,
    );
    expect(migrationSql).toMatch(
      /create unique index kitchen_daily_notes_event_date_key\s+on public\.kitchen_daily_notes \(org_id, event_id, date\) where event_id is not null/i,
    );
  });
});
