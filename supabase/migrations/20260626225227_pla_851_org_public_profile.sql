-- PLA-851: opt-in public profile for the camp directory.
--   public_profile_enabled — gates a camp into the public directory.
--   community_id           — places it in a browse group (PLA-852 communities).
-- Existing description / tagline / logo_url / hero_url serve as the public
-- profile content, so no new content columns are needed.

set lock_timeout = '2s';
set statement_timeout = '20s';

ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS public_profile_enabled boolean NOT NULL DEFAULT false;

ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS community_id uuid;

-- community_id is a brand-new, all-NULL column, so adding the FK validates
-- instantly. Squawk's preferred NOT VALID + VALIDATE split needs two separate
-- transactions, which a single Supabase migration can't do — and it's
-- unwarranted here (no existing rows to scan).
-- squawk-ignore adding-foreign-key-constraint, constraint-missing-not-valid
ALTER TABLE public.organizations ADD CONSTRAINT organizations_community_id_fkey FOREIGN KEY (community_id) REFERENCES public.communities (id) ON DELETE SET NULL;
