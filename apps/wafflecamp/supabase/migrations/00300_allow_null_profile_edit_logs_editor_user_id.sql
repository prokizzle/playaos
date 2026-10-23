-- Migration: Allow NULL on profile_edit_logs.editor_user_id
--
-- Same class of bug as shelters.owner_user_id (00299): the column was NOT NULL
-- while its FK was ON DELETE SET NULL, so deleting the editor's auth user throws
-- a NOT NULL violation instead of preserving the edit-history row with a null
-- actor. Unlike shelters.owner_user_id (an ownership column, fixed with
-- RESTRICT), editor_user_id is audit/attribution metadata — the edit log itself
-- should survive the editor's account being deleted, per the existing
-- attribution-column convention (see PROFILE_FK_NULLIFY in
-- src/lib/queries/profile-cleanup.ts). So the correct fix here is the opposite
-- direction: make the column nullable so the already-correct ON DELETE SET NULL
-- can actually run.

ALTER TABLE public.profile_edit_logs
  ALTER COLUMN editor_user_id DROP NOT NULL;
