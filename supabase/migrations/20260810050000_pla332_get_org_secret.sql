-- PLA-332: SQL helper get_org_secret(org_id, provider) for Vault-backed
-- org_integrations credentials (completes AC on top of PLA-927 / ADR-053).
--
-- Vault itself + credentials_vault_id shipped in 20260420072325 (supabase_vault)
-- and 20260718000000_pla927_org_integrations_credentials_vault. Writers use
-- vault.create_secret via packages/db/src/vault.ts; this RPC gives SQL/Edge and
-- privileged callers a single decrypt path keyed by (org, provider).
--
-- SECURITY DEFINER + service_role-only: vault.decrypted_secrets is not for
-- authenticated browser roles. Callers must use dbAdmin / service role.
-- search_path pinned empty (match get_givebutter_webhook_secret) to prevent hijacking.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE OR REPLACE FUNCTION public.get_org_secret(
  p_org_id uuid,
  p_provider text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_secret text;
BEGIN
  SELECT ds.decrypted_secret
    INTO v_secret
  FROM public.org_integrations oi
  INNER JOIN vault.decrypted_secrets ds ON ds.id = oi.credentials_vault_id
  WHERE oi.org_id = p_org_id
    AND oi.provider = p_provider
    AND oi.is_active IS TRUE
    AND oi.credentials_vault_id IS NOT NULL
  LIMIT 1;

  RETURN v_secret;
END;
$$;

COMMENT ON FUNCTION public.get_org_secret(uuid, text) IS
  'PLA-332: decrypt org_integrations credentials from Supabase Vault by org + provider. service_role only.';

REVOKE ALL ON FUNCTION public.get_org_secret(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_org_secret(uuid, text) TO service_role;
