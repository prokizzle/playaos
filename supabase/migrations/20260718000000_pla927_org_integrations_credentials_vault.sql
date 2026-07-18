-- PLA-927 / ADR-053: move org_integrations credentials into Supabase Vault.
-- The `supabase_vault` extension is already enabled (20260420072325_remote_schema.sql),
-- so this only adds the reference column. Credentials are stored via
-- vault.create_secret() and read via vault.decrypted_secrets (see packages/db/src/vault.ts).
-- A one-shot Node backfill migrates existing rows into Vault; a transitional read
-- fallback keeps legacy plaintext/env-key-encrypted rows working until a follow-up
-- migration drops the legacy `credentials` jsonb column.

set lock_timeout = '2s';
set statement_timeout = '30s';

alter table public.org_integrations
  add column if not exists credentials_vault_id uuid;

comment on column public.org_integrations.credentials_vault_id is
  'Supabase Vault secret UUID holding this integration''s credentials (ADR-053). Supersedes the legacy plaintext `credentials` jsonb.';
