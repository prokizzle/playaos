set lock_timeout = '2s';
set statement_timeout = '30s';

-- PLA-927 / ADR-053 Slice 2: move Givebutter secrets (api_key + webhook_secret)
-- into Supabase Vault. This column references the Vault secret holding the
-- {apiKey, webhookSecret} JSON blob. When set, the api_key/webhook_secret text
-- columns are cleared placeholders (kept NOT NULL as ""); a follow-up drops them
-- once the backfill completes.
alter table public.givebutter_integrations
  add column if not exists credentials_vault_id uuid;

comment on column public.givebutter_integrations.credentials_vault_id is
  'Supabase Vault secret id holding {apiKey, webhookSecret} JSON (ADR-053). When set, api_key/webhook_secret text columns are cleared placeholders.';

-- The Deno replay consumer (supabase/functions/process-queue) cannot import the
-- Node Vault helpers, and the vault schema must not be exposed via PostgREST.
-- This SECURITY DEFINER RPC lets it resolve an org's webhook secret over a
-- locked-down endpoint (service_role only). Falls back to the legacy plaintext
-- column until the backfill runs.
create or replace function public.get_givebutter_webhook_secret(p_org_id uuid)
returns text
language sql
security definer
set search_path to ''
as $$
  select coalesce(
    (select (ds.decrypted_secret::jsonb ->> 'webhookSecret')
       from vault.decrypted_secrets ds
      where ds.id = gi.credentials_vault_id),
    nullif(gi.webhook_secret, '')
  )
  from public.givebutter_integrations gi
  where gi.org_id = p_org_id and gi.is_active = true
  limit 1;
$$;

revoke all on function public.get_givebutter_webhook_secret(uuid) from public, anon, authenticated;
grant execute on function public.get_givebutter_webhook_secret(uuid) to service_role;
