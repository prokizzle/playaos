import { getTableColumns, getTableName } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { globalAccounts } from "./schema/schema";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const MIGRATION_RELATIVE = "supabase/migrations/20260626075519_pla_841_global_accounts.sql";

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

describe("PLA-841 global_accounts (platform identity)", () => {
  it("exposes the platform-identity table shape", () => {
    expect(getTableName(globalAccounts)).toBe("global_accounts");
    const columns = Object.keys(getTableColumns(globalAccounts));
    expect(columns).toEqual(
      expect.arrayContaining(["id", "email", "firstName", "lastName", "status", "createdAt", "updatedAt"]),
    );
  });

  it("mirrors auth.users 1:1 with a cascade FK on id", () => {
    expect(migrationSql).toMatch(/create table (?:public\.)?global_accounts/i);
    expect(migrationSql).toMatch(/id\s+uuid\s+primary key\s+references auth\.users\s*\(id\)\s+on delete cascade/i);
  });

  it("stores email as citext + unique", () => {
    expect(migrationSql).toMatch(/email\s+citext\s+not null/i);
    expect(migrationSql).toMatch(/unique \(email\)/i);
  });

  it("constrains status", () => {
    expect(migrationSql).toMatch(/status\s+text\s+not null\s+default 'active'/i);
    expect(migrationSql).toMatch(/active.*inactive.*suspended/i);
  });

  it("enables RLS with a self-scoped SELECT policy", () => {
    expect(migrationSql).toMatch(/alter table (?:public\.)?global_accounts enable row level security/i);
    expect(migrationSql).toMatch(/create policy global_accounts_select_self/i);
    expect(migrationSql).toMatch(/id = public\.current_supabase_user_id\(\)/i);
  });

  it("auto-maintains updated_at via the moddatetime trigger", () => {
    expect(migrationSql).toMatch(/create trigger handle_updated_at/i);
    expect(migrationSql).toMatch(/before update on (?:public\.)?global_accounts/i);
    expect(migrationSql).toMatch(/moddatetime\(updated_at\)/i);
  });
});
