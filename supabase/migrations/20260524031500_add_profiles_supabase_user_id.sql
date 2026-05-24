ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS supabase_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS profiles_supabase_user_id_org_id_key
  ON public.profiles USING btree (supabase_user_id, org_id)
  WHERE supabase_user_id IS NOT NULL;

COMMENT ON COLUMN public.profiles.supabase_user_id IS
  'Supabase Auth auth.users.id for the human account during the Clerk-to-Supabase Auth cutover.';
