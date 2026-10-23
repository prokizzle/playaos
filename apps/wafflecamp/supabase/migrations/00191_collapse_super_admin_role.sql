-- Migration: Collapse super_admin role into admin_roles
-- super_admin is no longer used as a top-level role value; it becomes an admin_role permission.
-- The app_role enum retains 'super_admin' for backward compatibility (Postgres makes enum
-- removal extremely painful when views and policies depend on the column type), but no rows
-- will have role='super_admin' after this migration. Application code enforces the 3-tier model.

-- ============================================================
-- Step 1: Data migration — move super_admin users to admin role
-- ============================================================

-- Add super_admin to admin_roles for existing super_admin users
UPDATE profiles
SET admin_roles = array_append(
  COALESCE(admin_roles, '{}'),
  'super_admin'
)
WHERE role = 'super_admin'
AND NOT ('super_admin' = ANY(COALESCE(admin_roles, '{}')));

-- Change role from super_admin to admin
UPDATE profiles
SET role = 'admin'
WHERE role = 'super_admin';

-- ============================================================
-- Step 2: Update database functions
-- ============================================================

-- is_admin() — simplified to check only 'admin' (no more super_admin role value)
CREATE OR REPLACE FUNCTION is_admin()
RETURNS BOOLEAN
LANGUAGE sql SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()
    AND (
      role = 'admin'
      OR is_developer = TRUE
    )
  )
$$;

COMMENT ON FUNCTION is_admin() IS 'Check if current user has admin access (admin role or is_developer)';

-- is_super_admin() — now checks admin_roles instead of role
CREATE OR REPLACE FUNCTION is_super_admin()
RETURNS BOOLEAN
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()
    AND (
      'super_admin' = ANY(admin_roles)
      OR is_developer = true
    )
  );
END;
$$;

-- has_role() — remove super_admin from role hierarchy (admin is now the top)
CREATE OR REPLACE FUNCTION has_role(required_role text)
RETURNS BOOLEAN
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  user_role text;
  role_levels jsonb := '{"applicant": 1, "member": 2, "admin": 3}'::jsonb;
BEGIN
  user_role := public.get_user_role();

  IF role_levels->>user_role IS NULL THEN
    RETURN false;
  END IF;

  IF role_levels->>required_role IS NULL THEN
    RETURN false;
  END IF;

  RETURN (role_levels->>user_role)::int >= (role_levels->>required_role)::int;
END;
$$;

COMMENT ON FUNCTION has_role(text) IS 'Checks if user has at least the specified role level. Respects hierarchy: admin > member > applicant.';

-- current_user_has_role(role_name) — returns true if current user has the specified admin_role,
-- or has super_admin in admin_roles, or is_developer (wildcard access)
CREATE OR REPLACE FUNCTION current_user_has_role(role_name text)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER
AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()
    AND (
      role_name = ANY(admin_roles)
      OR 'super_admin' = ANY(admin_roles)
      OR is_developer = true
    )
  );
END;
$$;

-- has_admin_role(user_id, role_name) — like current_user_has_role() but checks a specific user instead of auth.uid()
CREATE OR REPLACE FUNCTION has_admin_role(user_id uuid, role_name text)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER
AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM profiles
    WHERE id = user_id
    AND (
      role_name = ANY(admin_roles)
      OR 'super_admin' = ANY(admin_roles)
      OR is_developer = true
    )
  );
END;
$$;

-- ============================================================
-- Step 3: Update RLS policies
-- ============================================================

-- scholarships: Admin or finance admin_role full access (replaces admin/super_admin with admin role + finance admin_role)
DROP POLICY IF EXISTS "Admin full access" ON scholarships;
CREATE POLICY "Admin full access" ON scholarships
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND (
        profiles.role = 'admin'
        OR 'finance' = ANY(profiles.admin_roles)
      )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND (
        profiles.role = 'admin'
        OR 'finance' = ANY(profiles.admin_roles)
      )
    )
  );

-- listings: Anyone can read active listings (remove super_admin from JWT check)
DROP POLICY IF EXISTS "Anyone can read active listings" ON listings;
CREATE POLICY "Anyone can read active listings" ON listings
  FOR SELECT
  USING (
    status = 'active'
    OR auth.uid() = user_id
    OR (auth.jwt() ->> 'user_role') = 'admin'
  );

-- listing_flags: Users can read own flags (remove super_admin from JWT check)
DROP POLICY IF EXISTS "Users can read own flags" ON listing_flags;
CREATE POLICY "Users can read own flags" ON listing_flags
  FOR SELECT
  USING (
    auth.uid() = user_id
    OR (auth.jwt() ->> 'user_role') = 'admin'
  );

-- listings: Users can update own listings (remove super_admin from JWT check)
DROP POLICY IF EXISTS "Users can update own listings" ON listings;
CREATE POLICY "Users can update own listings" ON listings
  FOR UPDATE
  USING (
    auth.uid() = user_id
    OR (auth.jwt() ->> 'user_role') = 'admin'
  );

-- profiles: read directory (remove super_admin)
DROP POLICY IF EXISTS "profiles_read_directory" ON profiles;
CREATE POLICY "profiles_read_directory" ON profiles
  FOR SELECT
  USING (
    auth.uid() IS NOT NULL
    AND role IN ('member', 'admin')
  );

-- app_config: update (use is_super_admin() function which now checks admin_roles)
DROP POLICY IF EXISTS "app_config_update" ON app_config;
CREATE POLICY "app_config_update" ON app_config
  FOR UPDATE
  TO authenticated
  USING (public.is_super_admin());

-- ============================================================
-- Step 4: Update views that reference super_admin role
-- ============================================================

-- member_dues_status: remove super_admin from role filter
CREATE OR REPLACE VIEW member_dues_status AS
SELECT
  id AS user_id, name, email,
  status AS member_status,
  EXTRACT(year FROM now())::integer AS year,
  EXISTS (
    SELECT 1 FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
    AND dp.dues_type IN ('base_dues', 'standard_dues', 'supporter_dues', 'patron_dues')
    AND pay.payment_status = 'succeeded'
    AND dp.year = EXTRACT(year FROM now())::integer
  ) AS has_paid_base_dues,
  EXISTS (
    SELECT 1 FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
    AND dp.dues_type IN ('rv_30amp', 'rv_50amp')
    AND pay.payment_status = 'succeeded'
    AND dp.year = EXTRACT(year FROM now())::integer
  ) AS has_paid_rv_dues,
  (
    SELECT dp.dues_type::text
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
    AND dp.dues_type IN ('rv_30amp', 'rv_50amp')
    AND pay.payment_status = 'succeeded'
    AND dp.year = EXTRACT(year FROM now())::integer
    LIMIT 1
  ) AS rv_type,
  COALESCE((
    SELECT sum(dp.total)
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
    AND pay.payment_status = 'succeeded'
    AND dp.year = EXTRACT(year FROM now())::integer
    AND dp.dues_type IN ('base_dues', 'standard_dues', 'supporter_dues', 'patron_dues', 'rv_30amp', 'rv_50amp')
  ), 0) AS total_paid,
  COALESCE((
    SELECT sum(dp.total)
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
    AND pay.payment_status = 'succeeded'
    AND dp.year = EXTRACT(year FROM now())::integer
    AND dp.dues_type = 'donation'
  ), 0) AS total_donations,
  EXISTS (
    SELECT 1 FROM shelters s
    WHERE s.owner_user_id = p.id
    AND s.shelter_type IN ('rv', 'trailer')
    AND s.year = EXTRACT(year FROM now())::integer
  ) AS owns_rv_shelter,
  (
    SELECT s.rv_amperage
    FROM shelters s
    WHERE s.owner_user_id = p.id
    AND s.shelter_type IN ('rv', 'trailer')
    AND s.year = EXTRACT(year FROM now())::integer
    LIMIT 1
  ) AS rv_amperage
FROM profiles p
WHERE status IN ('approved', 'active') OR role = 'admin'
ORDER BY name;

-- ============================================================
-- Step 5: Tighten profiles_role_check constraint
-- ============================================================

-- Keep super_admin in constraint for rollback safety during migration window.
-- A follow-up migration can tighten to ('applicant', 'member', 'admin') once the rollback window passes.
ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE profiles ADD CONSTRAINT profiles_role_check
  CHECK (role IN ('applicant', 'member', 'admin', 'super_admin'));

-- ============================================================
-- Step 6: Update comments
-- ============================================================

COMMENT ON COLUMN profiles.role IS 'User role hierarchy: applicant < member < admin. The app_role enum still contains super_admin for backward compatibility but it is no longer used as a role value.';
COMMENT ON COLUMN profiles.is_developer IS 'Grants full admin portal access (equivalent to super_admin admin_role) without changing role. For developers who are also camp members.';
