-- Add invitation support to shelter assignments
-- Allows shelter owners to invite specific members, and admins to assign anyone.

-- 1. Add 'invited' status to the CHECK constraint
ALTER TABLE shelter_assignments DROP CONSTRAINT IF EXISTS shelter_assignments_status_check;
ALTER TABLE shelter_assignments ADD CONSTRAINT shelter_assignments_status_check
  CHECK (status IN ('pending', 'confirmed', 'invited', 'declined'));

-- 2. Add invited_by column (who sent the invitation)
ALTER TABLE shelter_assignments ADD COLUMN IF NOT EXISTS invited_by UUID REFERENCES auth.users(id);

-- 3. Allow shelter owners to create invitations for their own shelters
-- (existing RLS only allows admin writes to shelter_assignments)
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE policyname = 'shelter_assignments_owner_invite'
  ) THEN
    CREATE POLICY shelter_assignments_owner_invite ON shelter_assignments
      FOR INSERT TO authenticated
      WITH CHECK (
        EXISTS (
          SELECT 1 FROM shelters s
          WHERE s.id = shelter_id
            AND s.owner_user_id = auth.uid()
        )
        AND status = 'invited'
        AND invited_by = auth.uid()
      );
  END IF;
END $$;

-- 4. Allow invitees to update their own invitations (accept/decline)
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE policyname = 'shelter_assignments_invitee_respond'
  ) THEN
    CREATE POLICY shelter_assignments_invitee_respond ON shelter_assignments
      FOR UPDATE TO authenticated
      USING (
        user_id = auth.uid()
        AND status = 'invited'
      )
      WITH CHECK (
        user_id = auth.uid()
        AND status IN ('confirmed', 'declined')
      );
  END IF;
END $$;
