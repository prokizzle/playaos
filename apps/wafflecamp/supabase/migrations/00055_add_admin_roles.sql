-- Migration: Granular Admin Roles
-- Adds capability-based access control for finance and other admin functions

-- Add admin_roles array column to profiles
ALTER TABLE profiles
ADD COLUMN IF NOT EXISTS admin_roles TEXT[] DEFAULT '{}';

-- Create index for role lookups
CREATE INDEX IF NOT EXISTS idx_profiles_admin_roles ON profiles USING GIN (admin_roles);

-- Seed finance role for existing super_admins (they should have all capabilities)
UPDATE profiles
SET admin_roles = ARRAY['finance', 'operations', 'membership']
WHERE role = 'super_admin' AND (admin_roles IS NULL OR admin_roles = '{}');

-- Grant finance role to regular admins by default (can be removed later)
UPDATE profiles
SET admin_roles = ARRAY['finance']
WHERE role = 'admin' AND (admin_roles IS NULL OR admin_roles = '{}');

-- Create helper function to check if user has a specific admin role
CREATE OR REPLACE FUNCTION has_admin_role(user_id UUID, role_name TEXT)
RETURNS BOOLEAN AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM profiles
    WHERE id = user_id
    AND role_name = ANY(admin_roles)
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Create helper function to check if current user has a specific admin role
CREATE OR REPLACE FUNCTION current_user_has_role(role_name TEXT)
RETURNS BOOLEAN AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()
    AND role_name = ANY(admin_roles)
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- RLS policy for payments table: only finance role can see full details
-- First, check if payments table exists
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'payments') THEN
    -- Drop existing policy if it exists
    DROP POLICY IF EXISTS "Finance admins can view all payments" ON payments;

    -- Create new policy for finance role
    CREATE POLICY "Finance admins can view all payments"
      ON payments
      FOR SELECT
      TO authenticated
      USING (
        -- User can see their own payments
        user_id = auth.uid()
        OR
        -- Or user has finance role
        current_user_has_role('finance')
        OR
        -- Or user is super_admin
        EXISTS (
          SELECT 1 FROM profiles
          WHERE id = auth.uid()
          AND role = 'super_admin'
        )
      );
  END IF;
END $$;

-- Add comment
COMMENT ON COLUMN profiles.admin_roles IS 'Array of admin capabilities: finance, operations, membership, etc.';

-- RLS policies for discounts_applied table: only finance role can see discount details
-- This protects scholarship information from general admins
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'discounts_applied') THEN
    -- Drop existing policy if it exists
    DROP POLICY IF EXISTS "Users can see their own discounts" ON discounts_applied;
    DROP POLICY IF EXISTS "Finance admins can view all discounts" ON discounts_applied;

    -- Users can see their own discounts
    CREATE POLICY "Users can see their own discounts"
      ON discounts_applied
      FOR SELECT
      TO authenticated
      USING (user_id = auth.uid());

    -- Finance admins can view all discounts
    CREATE POLICY "Finance admins can view all discounts"
      ON discounts_applied
      FOR SELECT
      TO authenticated
      USING (
        current_user_has_role('finance')
        OR
        EXISTS (
          SELECT 1 FROM profiles
          WHERE id = auth.uid()
          AND role = 'super_admin'
        )
      );

    -- Finance admins can manage discounts
    CREATE POLICY "Finance admins can manage discounts"
      ON discounts_applied
      FOR ALL
      TO authenticated
      USING (
        current_user_has_role('finance')
        OR
        EXISTS (
          SELECT 1 FROM profiles
          WHERE id = auth.uid()
          AND role = 'super_admin'
        )
      );
  END IF;
END $$;

-- RLS policies for discount_codes table: only finance role can view/manage
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'discount_codes') THEN
    DROP POLICY IF EXISTS "Finance admins can view discount codes" ON discount_codes;
    DROP POLICY IF EXISTS "Finance admins can manage discount codes" ON discount_codes;

    CREATE POLICY "Finance admins can view discount codes"
      ON discount_codes
      FOR SELECT
      TO authenticated
      USING (
        current_user_has_role('finance')
        OR
        EXISTS (
          SELECT 1 FROM profiles
          WHERE id = auth.uid()
          AND role = 'super_admin'
        )
      );

    CREATE POLICY "Finance admins can manage discount codes"
      ON discount_codes
      FOR ALL
      TO authenticated
      USING (
        current_user_has_role('finance')
        OR
        EXISTS (
          SELECT 1 FROM profiles
          WHERE id = auth.uid()
          AND role = 'super_admin'
        )
      );
  END IF;
END $$;
