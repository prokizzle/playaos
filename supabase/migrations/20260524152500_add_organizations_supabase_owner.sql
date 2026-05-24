ALTER TABLE public.organizations
  ALTER COLUMN clerk_org_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS owner_supabase_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

UPDATE public.organizations AS org
SET owner_supabase_user_id = profile.supabase_user_id
FROM public.profiles AS profile
JOIN auth.users AS auth_user
  ON auth_user.id = profile.supabase_user_id
WHERE org.owner_supabase_user_id IS NULL
  AND org.owner_clerk_user_id IS NOT NULL
  AND profile.org_id = org.id
  AND profile.clerk_user_id = org.owner_clerk_user_id
  AND profile.supabase_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS organizations_owner_supabase_user_id_idx
  ON public.organizations USING btree (owner_supabase_user_id)
  WHERE owner_supabase_user_id IS NOT NULL;

DO $$
DECLARE
  missed_count integer;
BEGIN
  SELECT count(*) INTO missed_count
  FROM public.organizations AS org
  JOIN public.profiles AS profile
    ON profile.org_id = org.id
    AND profile.clerk_user_id = org.owner_clerk_user_id
    AND profile.supabase_user_id IS NOT NULL
  JOIN auth.users AS auth_user
    ON auth_user.id = profile.supabase_user_id
  WHERE org.owner_clerk_user_id IS NOT NULL
    AND org.owner_supabase_user_id IS NULL;

  IF missed_count > 0 THEN
    RAISE EXCEPTION 'owner_supabase_user_id backfill missed % organizations with matching Supabase users', missed_count;
  END IF;
END $$;

COMMENT ON COLUMN public.organizations.owner_supabase_user_id IS
  'Supabase Auth auth.users.id for the platform owner during the Clerk-to-Supabase Auth cutover.';
