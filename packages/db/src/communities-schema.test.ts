import { getTableColumns, getTableName } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { communities } from "./schema/schema";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const MIGRATION_RELATIVE = "supabase/migrations/20260626224936_pla_852_communities.sql";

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

describe("PLA-852 communities", () => {
  it("exposes the communities table shape", () => {
    expect(getTableName(communities)).toBe("communities");
    const columns = Object.keys(getTableColumns(communities));
    expect(columns).toEqual(expect.arrayContaining(["id", "name", "slug", "description", "createdAt", "updatedAt"]));
  });

  it("creates the table with a unique slug", () => {
    expect(migrationSql).toMatch(/create table public\.communities/i);
    expect(migrationSql).toMatch(/unique \(slug\)/i);
  });

  it("enables RLS with a select policy and an updated_at trigger", () => {
    expect(migrationSql).toMatch(/alter table public\.communities enable row level security/i);
    expect(migrationSql).toMatch(/create policy communities_select/i);
    expect(migrationSql).toMatch(/create trigger handle_updated_at/i);
    expect(migrationSql).toMatch(/moddatetime\(updated_at\)/i);
  });
});
