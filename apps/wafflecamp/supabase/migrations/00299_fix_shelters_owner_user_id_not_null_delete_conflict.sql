-- Migration: Fix shelters.owner_user_id NOT NULL vs ON DELETE SET NULL conflict
--
-- shelters.owner_user_id is NOT NULL (every shelter must have an owner), but its
-- FK to profiles(id) was ON DELETE SET NULL. Deleting a shelter's owning profile
-- (e.g. via auth.admin.deleteUser or the admin account-merge/delete tools) fails
-- with a NOT NULL constraint violation raised from *inside* the SET NULL trigger
-- itself, instead of a clean, actionable error — the delete aborts with a
-- confusing low-level Postgres error rather than telling the admin "this member
-- still owns a shelter, resolve that first."
--
-- Switch to ON DELETE RESTRICT: owner_user_id is an ownership column, not an
-- attribution column, so silently orphaning or nulling it is never correct — the
-- shelter must be reassigned or deleted before its owner's profile can be. This
-- matches the RESTRICT pattern already used for dues_payments.user_id (see
-- 00227_add_profiles_fk_to_dues_payments.sql) and gives a clear, expected error
-- instead of the current constraint-conflict crash (surfaced while merging
-- duplicate member accounts — WAFW-437).

ALTER TABLE public.shelters
  DROP CONSTRAINT IF EXISTS shelters_owner_user_id_fkey;

ALTER TABLE public.shelters
  ADD CONSTRAINT shelters_owner_user_id_fkey
  FOREIGN KEY (owner_user_id) REFERENCES public.profiles(id) ON DELETE RESTRICT NOT VALID;

ALTER TABLE public.shelters
  VALIDATE CONSTRAINT shelters_owner_user_id_fkey;
