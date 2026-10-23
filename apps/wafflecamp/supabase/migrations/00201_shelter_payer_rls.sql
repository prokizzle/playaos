-- RLS policies for the payer to manage pending shelter requests
-- (rows where requested_payer_user_id = auth.uid())

-- Payer can UPDATE their pending requests (approve → set shelter_id, clear requested_payer_user_id)
CREATE POLICY shelter_assignments_payer_update
  ON shelter_assignments FOR UPDATE TO authenticated
  USING (
    auth.uid() = requested_payer_user_id
    AND status = 'pending'
  )
  WITH CHECK (true);

-- Payer can DELETE declined requests
CREATE POLICY shelter_assignments_payer_delete
  ON shelter_assignments FOR DELETE TO authenticated
  USING (
    auth.uid() = requested_payer_user_id
    AND status = 'pending'
  );
