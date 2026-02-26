-- Fix: shelter owner self-assignment was blocked by RLS.
-- The existing INSERT policy (shelter_assignments_owner_invite) only permits
-- status='invited' rows, so the owner's confirmed self-assignment silently failed.

-- Allow shelter owner to create their own confirmed assignment
CREATE POLICY shelter_assignments_owner_self
  ON shelter_assignments
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND is_owner = true
    AND status = 'confirmed'
    AND EXISTS (
      SELECT 1 FROM shelters s
      WHERE s.id = shelter_id AND s.owner_user_id = auth.uid()
    )
  );

-- Allow any authenticated user to request to join a shelter (pending status)
CREATE POLICY shelter_assignments_join_request
  ON shelter_assignments
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND is_owner = false
    AND status = 'pending'
  );
