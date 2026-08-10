/**
 * PLA-332 — structural coverage for get_org_secret migration.
 */

import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { join } from "node:path";

const REPO_ROOT = join(__dirname, "../../../..");
const MIGRATION = join(REPO_ROOT, "supabase/migrations/20260810050000_pla332_get_org_secret.sql");

describe("PLA-332 get_org_secret migration", () => {
  const sql = readFileSync(MIGRATION, "utf8");

  it("defines public.get_org_secret(uuid, text) with provider arg", () => {
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.get_org_secret\s*\(\s*p_org_id uuid/i);
    expect(sql).toMatch(/p_provider text/i);
    expect(sql).toMatch(/RETURNS text/i);
  });

  it("joins org_integrations to vault.decrypted_secrets via credentials_vault_id", () => {
    expect(sql).toMatch(/org_integrations/i);
    expect(sql).toMatch(/vault\.decrypted_secrets/i);
    expect(sql).toMatch(/credentials_vault_id/i);
  });

  it("is SECURITY DEFINER with empty search_path and service_role-only execute", () => {
    expect(sql).toMatch(/SECURITY DEFINER/i);
    expect(sql).toMatch(/SET search_path TO ''/i);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.get_org_secret/i);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.get_org_secret\(uuid, text\) TO service_role/i);
  });
});
