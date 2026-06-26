import { getTableColumns } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { organizations } from "./schema/schema";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const MIGRATION_RELATIVE = "supabase/migrations/20260626225227_pla_851_org_public_profile.sql";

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

describe("PLA-851 org public profile", () => {
  it("adds public-profile columns to organizations", () => {
    const columns = Object.keys(getTableColumns(organizations));
    expect(columns).toEqual(expect.arrayContaining(["publicProfileEnabled", "communityId"]));
  });

  it("adds the columns with safe defaults in the migration", () => {
    expect(migrationSql).toMatch(/add column if not exists public_profile_enabled boolean not null default false/i);
    expect(migrationSql).toMatch(/add column if not exists community_id uuid/i);
  });

  it("adds the community FK (on delete set null)", () => {
    expect(migrationSql).toMatch(
      /add constraint organizations_community_id_fkey\s+foreign key \(community_id\) references public\.communities \(id\) on delete set null/i,
    );
  });
});
