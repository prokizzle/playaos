-- PLA-841: Platform identity for users — the canonical Supabase "account",
-- mirroring auth.users 1:1 (id references auth.users on delete cascade, per the
-- Supabase "Managing User Data" guide). Distinct from `profiles`, which is
-- per-org membership/roles (org_id NOT NULL). A public / gift-layer user has a
-- public.global_accounts row and zero profiles; joining or creating a camp
-- provisions a profile for the same id. Provisioning (security-definer trigger +
-- backfill of existing auth.users) lands in PLA-842.

-- Guard the auth.users FK lock (Squawk require-timeout-settings).
set lock_timeout = '2s';
set statement_timeout = '20s';

CREATE TABLE public.global_accounts (
  id          uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  email       citext NOT NULL,
  first_name  text,
  last_name   text,
  status      text NOT NULL DEFAULT 'active'
                CHECK (status = ANY (ARRAY['active'::text, 'inactive'::text, 'suspended'::text])),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT global_accounts_email_key UNIQUE (email)
);

ALTER TABLE public.global_accounts ENABLE ROW LEVEL SECURITY;

-- SELECT-only RLS: a user reads their own account. Writes (provisioning, admin)
-- go through the privileged RLS-bypassing client / security-definer trigger
-- (ADR-013 + PLA-842), so no INSERT/UPDATE policy is defined here.
CREATE POLICY global_accounts_select_self ON public.global_accounts
  FOR SELECT
  TO authenticated
  USING (id = public.current_supabase_user_id());

-- Auto-maintain updated_at via the moddatetime extension, matching every other
-- table's `handle_updated_at` trigger.
DROP TRIGGER IF EXISTS handle_updated_at ON public.global_accounts;
CREATE TRIGGER handle_updated_at
  BEFORE UPDATE ON public.global_accounts
  FOR EACH ROW EXECUTE FUNCTION moddatetime(updated_at);
