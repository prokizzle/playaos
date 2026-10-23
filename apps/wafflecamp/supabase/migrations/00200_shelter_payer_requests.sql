-- Allow pre-shelter join requests: a member can request to join
-- a payer's future RV before the payer has created it.

-- Make shelter_id nullable (was NOT NULL)
ALTER TABLE shelter_assignments ALTER COLUMN shelter_id DROP NOT NULL;

-- Add requested_payer_user_id for pre-shelter requests
ALTER TABLE shelter_assignments
  ADD COLUMN requested_payer_user_id UUID REFERENCES profiles(id);

-- Either shelter_id or requested_payer_user_id must be set, not both
ALTER TABLE shelter_assignments
  ADD CONSTRAINT shelter_assignments_shelter_or_payer_check
  CHECK (
    (shelter_id IS NOT NULL AND requested_payer_user_id IS NULL)
    OR (shelter_id IS NULL AND requested_payer_user_id IS NOT NULL)
  );

-- Index for querying pending requests by payer
CREATE INDEX idx_shelter_assignments_requested_payer
  ON shelter_assignments (requested_payer_user_id)
  WHERE requested_payer_user_id IS NOT NULL;

-- RLS: authenticated users can insert payer requests for themselves
CREATE POLICY shelter_assignments_payer_request
  ON shelter_assignments FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND requested_payer_user_id IS NOT NULL
    AND status = 'pending'
    AND is_owner = false
  );

-- RLS: allow delete of own payer requests (for "change mind" flow)
CREATE POLICY shelter_assignments_delete_own_payer_request
  ON shelter_assignments FOR DELETE TO authenticated
  USING (
    auth.uid() = user_id
    AND requested_payer_user_id IS NOT NULL
    AND status = 'pending'
  );
