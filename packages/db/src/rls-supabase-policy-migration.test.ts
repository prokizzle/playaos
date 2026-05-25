import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const migrationPath = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../supabase/migrations/20260525090000_rls_policies_use_supabase_user_id.sql",
);

describe("Supabase RLS policy migration", () => {
  const sql = readFileSync(migrationPath, "utf8");

  it("moves identity checks to Supabase user ids", () => {
    expect(sql).toContain("supabase_user_id = public.current_supabase_user_id()");
    expect(sql).not.toContain("clerk_user_id = public.current_clerk_user_id()");
  });

  it("replaces the policy families that had explicit user identity checks", () => {
    expect(sql).toContain('DROP POLICY IF EXISTS "profiles_insert"');
    expect(sql).toContain('DROP POLICY IF EXISTS "applications_select"');
    expect(sql).toContain('DROP POLICY IF EXISTS "payments_select"');
    expect(sql).toContain('DROP POLICY IF EXISTS "dues_payments_select"');
    expect(sql).toContain('DROP POLICY IF EXISTS "api_keys_select"');
    expect(sql).toContain('DROP POLICY IF EXISTS "app_config_update"');
    expect(sql).toContain('DROP POLICY IF EXISTS "page_blocks_read_org"');
  });
});
