set lock_timeout = '2s';
set statement_timeout = '30s';

-- PLA-927 / ADR-053 Slice 3: move Google OAuth tokens (access_token + refresh_token)
-- into Supabase Vault for both admin_google_tokens (per-user) and
-- org_google_connections (per-org camp calendar). token_expires_at and
-- granted_scopes stay plaintext columns (not secrets; the expiry drives the cron
-- window filter and scopes are read directly). When credentials_vault_id is set,
-- the access_token/refresh_token text columns are cleared placeholders ("").
alter table public.admin_google_tokens
  add column if not exists credentials_vault_id uuid;
comment on column public.admin_google_tokens.credentials_vault_id is
  'Supabase Vault secret id holding {access_token, refresh_token} JSON (ADR-053). When set, the access_token/refresh_token text columns are cleared placeholders.';

alter table public.org_google_connections
  add column if not exists credentials_vault_id uuid;
comment on column public.org_google_connections.credentials_vault_id is
  'Supabase Vault secret id holding {access_token, refresh_token} JSON (ADR-053). When set, the access_token/refresh_token text columns are cleared placeholders.';

-- The cron-token-expiry Deno Edge Function both reads the admin refresh token and
-- writes rotated tokens back; it cannot import the Node Vault helpers and the
-- vault schema must not be exposed via PostgREST. These two SECURITY DEFINER RPCs
-- (service_role only) give it a locked-down read + read-modify-write path.

-- Read: resolve an admin user's current refresh token (Vault, else legacy column).
create or replace function public.get_admin_google_refresh_token(p_user_id uuid)
returns text
language sql
security definer
set search_path to ''
as $$
  select coalesce(
    (select (ds.decrypted_secret::jsonb ->> 'refresh_token')
       from vault.decrypted_secrets ds
      where ds.id = t.credentials_vault_id),
    nullif(t.refresh_token, '')
  )
  from public.admin_google_tokens t
  where t.user_id = p_user_id
  limit 1;
$$;
revoke all on function public.get_admin_google_refresh_token(uuid) from public, anon, authenticated;
grant execute on function public.get_admin_google_refresh_token(uuid) to service_role;

-- Write: rotate an admin user's tokens, PRESERVING the stored refresh_token when
-- the caller passes '' (Google omits it on silent refresh). Read-modify-write on
-- the Vault blob; falls back to the plaintext columns for not-yet-backfilled rows.
create or replace function public.set_admin_google_tokens(
  p_user_id uuid,
  p_access_token text,
  p_refresh_token text,
  p_token_expires_at timestamptz
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_vault_id uuid;
  v_existing_refresh text;
begin
  select credentials_vault_id into v_vault_id
  from public.admin_google_tokens
  where user_id = p_user_id
  for update;

  if not found then
    return;
  end if;

  if v_vault_id is not null then
    select (ds.decrypted_secret::jsonb ->> 'refresh_token') into v_existing_refresh
    from vault.decrypted_secrets ds
    where ds.id = v_vault_id;

    perform vault.update_secret(
      v_vault_id,
      jsonb_build_object(
        'access_token', p_access_token,
        'refresh_token', coalesce(nullif(p_refresh_token, ''), v_existing_refresh, '')
      )::text
    );
    update public.admin_google_tokens
      set token_expires_at = p_token_expires_at, updated_at = now()
      where user_id = p_user_id;
  else
    update public.admin_google_tokens
      set access_token = p_access_token,
          refresh_token = coalesce(nullif(p_refresh_token, ''), refresh_token),
          token_expires_at = p_token_expires_at,
          updated_at = now()
      where user_id = p_user_id;
  end if;
end;
$$;
revoke all on function public.set_admin_google_tokens(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.set_admin_google_tokens(uuid, text, text, timestamptz) to service_role;

-- Purge the Vault secret whenever a token row is deleted — covers app-level
-- disconnects, INVALID_GRANT cleanup, AND the org_google_connections ON DELETE
-- CASCADE from organizations (which runs no app code). A BEFORE DELETE trigger is
-- the only way to catch the cascade; using it for both tables keeps purge in one
-- place and prevents orphaned Vault secrets.
create or replace function public.purge_google_vault_secret()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if old.credentials_vault_id is not null then
    delete from vault.secrets where id = old.credentials_vault_id;
  end if;
  return old;
end;
$$;

-- Parity with the RPCs: a trigger function is only invokable as a trigger, but
-- revoke the default PUBLIC execute grant anyway for consistency/defense in depth.
revoke all on function public.purge_google_vault_secret() from public;

drop trigger if exists trg_purge_admin_google_vault_secret on public.admin_google_tokens;
create trigger trg_purge_admin_google_vault_secret
  before delete on public.admin_google_tokens
  for each row execute function public.purge_google_vault_secret();

drop trigger if exists trg_purge_org_google_vault_secret on public.org_google_connections;
create trigger trg_purge_org_google_vault_secret
  before delete on public.org_google_connections
  for each row execute function public.purge_google_vault_secret();
