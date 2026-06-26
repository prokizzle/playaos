-- PLA-842: Provision + keep-in-sync public.global_accounts from auth.users.
-- A SECURITY DEFINER trigger upserts a global_accounts row whenever an auth user
-- is created OR their email / name metadata changes, so global_accounts tracks
-- auth.users (the Supabase handle_new_user pattern, extended to updates). Plus a
-- one-time idempotent backfill of existing users. Builds on the global_accounts
-- table from PLA-841.

set lock_timeout = '2s';
set statement_timeout = '60s';

-- global_accounts mirrors auth.users, which is the source of truth for email:
--   * email is nullable there (phone-only / anonymous auth), and
--   * email uniqueness is governed by auth's own policy (which can permit
--     duplicate emails when that Supabase setting is enabled).
-- So the mirror must not impose stricter rules — otherwise the trigger/backfill
-- could raise a NOT NULL or UNIQUE violation inside an auth transaction and
-- break signups. Relax email to nullable and replace the UNIQUE constraint with
-- a plain index (keeps fast lookups, drops the redundant enforcement). Safe to
-- alter: global_accounts is brand-new + empty (PLA-841 shipped minutes earlier).
-- squawk-ignore ban-drop-not-null
ALTER TABLE public.global_accounts ALTER COLUMN email DROP NOT NULL;
ALTER TABLE public.global_accounts DROP CONSTRAINT IF EXISTS global_accounts_email_key;
-- Plain (non-concurrent) index is fine: the table is empty, and CONCURRENTLY
-- can't run inside the transactional migration anyway. IF NOT EXISTS keeps it
-- idempotent on reruns / partially-applied environments.
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX IF NOT EXISTS idx_global_accounts_email ON public.global_accounts (email);

-- SECURITY DEFINER + empty search_path (Supabase-recommended): all object
-- references are fully schema-qualified so the function can't be hijacked by a
-- caller's search_path.
CREATE OR REPLACE FUNCTION public.handle_new_global_account()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.global_accounts (id, email, first_name, last_name)
  VALUES (
    NEW.id,
    NEW.email,
    NULLIF(NEW.raw_user_meta_data ->> 'first_name', ''),
    NULLIF(NEW.raw_user_meta_data ->> 'last_name', '')
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    first_name = EXCLUDED.first_name,
    last_name = EXCLUDED.last_name;
  -- updated_at is maintained by the handle_updated_at moddatetime trigger (PLA-841).
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sync_global_account_from_auth_user ON auth.users;
CREATE TRIGGER sync_global_account_from_auth_user
  AFTER INSERT OR UPDATE OF email, raw_user_meta_data ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_global_account();

-- One-time idempotent backfill of existing users (self-correcting on rerun).
INSERT INTO public.global_accounts (id, email, first_name, last_name)
SELECT u.id,
       u.email,
       NULLIF(u.raw_user_meta_data ->> 'first_name', ''),
       NULLIF(u.raw_user_meta_data ->> 'last_name', '')
FROM auth.users u
ON CONFLICT (id) DO UPDATE SET
  email = EXCLUDED.email,
  first_name = EXCLUDED.first_name,
  last_name = EXCLUDED.last_name;
