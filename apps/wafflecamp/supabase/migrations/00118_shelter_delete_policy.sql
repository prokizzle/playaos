-- Allow shelter owners to delete their own shelter.
-- Admin delete is already covered by "shelters_admin" (FOR ALL).
-- shelter_assignments cascade on delete, so no orphaned rows.
CREATE POLICY "shelters_owner_delete" ON shelters FOR DELETE
  USING (owner_user_id = auth.uid());
