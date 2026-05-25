import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const migrationPath = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../supabase/migrations/20260524052000_supabase_auth_hook_claims.sql",
);

describe("Supabase Auth Hook migration", () => {
  const sql = readFileSync(migrationPath, "utf8");

  it("maps Supabase OAuth tokens to PlayaOS org and profile claims", () => {
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.custom_access_token_hook(event jsonb)");
    expect(sql).toContain("oauth_client_id text := nullif(claims ->> 'client_id', '')");
    expect(sql).toContain("c.supabase_client_id = oauth_client_id");
    expect(sql).toContain("p.supabase_user_id = (event ->> 'user_id')::uuid");
    expect(sql).toContain("jsonb_set(claims, '{org_id}', to_jsonb(playa_org_id::text), true)");
    expect(sql).toContain("jsonb_set(claims, '{profile_id}', to_jsonb(playa_profile_id::text), true)");
    expect(sql).toContain("jsonb_set(claims, '{profile_role}', to_jsonb(playa_role), true)");
  });

  it("keeps direct non-OAuth tokens unchanged", () => {
    expect(sql).toContain("IF oauth_client_id IS NULL THEN");
    expect(sql).toContain("RETURN event;");
  });

  it("grants only the Supabase Auth role access to the hook and lookup tables", () => {
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.custom_access_token_hook(jsonb) TO supabase_auth_admin");
    expect(sql).toContain("GRANT SELECT ON TABLE public.oauth_clients TO supabase_auth_admin");
    expect(sql).toContain("GRANT SELECT ON TABLE public.profiles TO supabase_auth_admin");
    expect(sql).toContain(
      "REVOKE EXECUTE ON FUNCTION public.custom_access_token_hook(jsonb) FROM authenticated, anon, public",
    );
  });

  it("adds Supabase-compatible RLS helper functions without removing the legacy org fallback", () => {
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.current_org_id()");
    expect(sql).toContain("auth.jwt() ->> 'org_id'");
    expect(sql).toContain("(auth.jwt() -> 'publicMetadata'::text) ->> 'orgId'::text");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.current_supabase_user_id()");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.current_profile_id()");
  });

  it("pins search_path on new and replaced functions", () => {
    expect(sql).toContain("ALTER FUNCTION public.current_org_id() SET search_path = 'public, pg_temp'");
    expect(sql).toContain("ALTER FUNCTION public.current_supabase_user_id() SET search_path = 'public, pg_temp'");
    expect(sql).toContain("ALTER FUNCTION public.current_profile_id() SET search_path = 'public, pg_temp'");
    expect(sql).toContain("ALTER FUNCTION public.custom_access_token_hook(jsonb) SET search_path = 'public, pg_temp'");
  });
});
