-- Migration: Add FK from dues_payments.user_id to profiles.id
--
-- The payments and scholarships pages use `profiles!dues_payments_user_id_fkey`
-- join hints via PostgREST. The existing FK dues_payments.user_id → auth.users(id)
-- is invisible to PostgREST (crosses schemas), so a direct FK to profiles(id) is
-- required for PostgREST to resolve the join.
--
-- Two-step approach: ADD NOT VALID avoids a full table scan during constraint creation.
-- VALIDATE CONSTRAINT checks existing rows under a non-blocking SHARE UPDATE EXCLUSIVE
-- lock and marks the FK as trusted so the query planner can use it.
-- profiles.id = auth.users.id by design, so existing rows will be valid.
--
-- ON DELETE RESTRICT (not CASCADE): user_id is an attribution column — deleting a
-- profile is blocked while dues_payments rows still reference it; this FK does not
-- CASCADE from profiles. In practice, deleteUser() cascades auth.users → dues_payments
-- (via the auth.users FK) before the profiles cascade, so RESTRICT does not block
-- normal auth user deletion.
--
-- Wrapped in DO block so the migration is safe if the constraint already exists locally.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    WHERE n.nspname = 'public'
      AND t.relname = 'dues_payments'
      AND c.conname = 'dues_payments_user_id_profiles_fkey'
  ) THEN
    ALTER TABLE public.dues_payments
      ADD CONSTRAINT dues_payments_user_id_profiles_fkey
      FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE RESTRICT NOT VALID;
  END IF;
END $$;

ALTER TABLE public.dues_payments
  VALIDATE CONSTRAINT dues_payments_user_id_profiles_fkey;
