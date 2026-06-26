import { describe, expect, it } from "vitest";

import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const MIGRATION_RELATIVE = "supabase/migrations/20260626161100_pla_842_global_accounts_provisioning.sql";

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

describe("PLA-842 global_accounts provisioning", () => {
  it("defines a SECURITY DEFINER trigger function with an empty search_path", () => {
    expect(migrationSql).toMatch(/create or replace function public\.handle_new_global_account\(\)/i);
    expect(migrationSql).toMatch(/security definer/i);
    expect(migrationSql).toMatch(/set search_path = ''/i);
  });

  it("upserts global_accounts from the auth user so it never drifts", () => {
    expect(migrationSql).toMatch(/insert into public\.global_accounts \(id, email, first_name, last_name\)/i);
    expect(migrationSql).toMatch(/new\.raw_user_meta_data ->> 'first_name'/i);
    expect(migrationSql).toMatch(/on conflict \(id\) do update set/i);
    expect(migrationSql).toMatch(/email = excluded\.email/i);
  });

  it("syncs on insert AND email/metadata update (keeps email 1:1 with auth.users)", () => {
    expect(migrationSql).toMatch(/create trigger sync_global_account_from_auth_user/i);
    expect(migrationSql).toMatch(/after insert or update of email, raw_user_meta_data on auth\.users/i);
    expect(migrationSql).toMatch(/execute function public\.handle_new_global_account\(\)/i);
  });

  it("backfills existing auth.users with an idempotent upsert", () => {
    expect(migrationSql).toMatch(/from auth\.users u/i);
    expect(migrationSql).toMatch(/on conflict \(id\) do update set/i);
  });

  it("relaxes email to match auth.users (nullable + non-unique) so auth txns can't fail on it", () => {
    expect(migrationSql).toMatch(/alter table public\.global_accounts alter column email drop not null/i);
    expect(migrationSql).toMatch(/drop constraint if exists global_accounts_email_key/i);
    expect(migrationSql).toMatch(
      /create index if not exists idx_global_accounts_email on public\.global_accounts \(email\)/i,
    );
  });

  it("does not redundantly set updated_at (left to the moddatetime trigger)", () => {
    expect(migrationSql).not.toMatch(/updated_at = now\(\)/i);
  });
});
