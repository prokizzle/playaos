-- Migration: Add FK from admin_google_tokens.user_id to profiles.id
--
-- The token-expiry cron uses `profiles!inner` join via PostgREST, which requires
-- a direct FK between the two tables. The existing FK points to auth.users(id);
-- this adds a second FK to profiles(id) so PostgREST can resolve the join.
--
-- Two-step approach: ADD NOT VALID avoids a full table scan during constraint creation
-- (takes a brief SHARE ROW EXCLUSIVE lock without scanning rows). VALIDATE CONSTRAINT
-- then checks existing rows under a SHARE UPDATE EXCLUSIVE lock (non-blocking for reads)
-- and marks the FK as trusted so the query planner can use it.
-- profiles.id = auth.users.id by design, so existing rows will be valid.
--
-- ON DELETE RESTRICT (not CASCADE): PostgREST only needs the FK relationship to exist
-- to resolve profiles!inner joins — CASCADE is unnecessary. RESTRICT ensures profile
-- deletion fails if tokens still exist, preserving the app's explicit revocation flow
-- via revokeAllScopes(). In practice, deleteUser() cascades auth.users → admin_google_tokens
-- (via the original auth.users FK) before the profiles cascade fires, so RESTRICT
-- does not block normal auth user deletion.

ALTER TABLE admin_google_tokens
  ADD CONSTRAINT admin_google_tokens_user_id_profiles_fkey
  FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE RESTRICT NOT VALID;

ALTER TABLE admin_google_tokens
  VALIDATE CONSTRAINT admin_google_tokens_user_id_profiles_fkey;
