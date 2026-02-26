-- Migrate data from members table to profiles table
-- Only migrates members that have an auth_user_id (linked to auth.users)

-- First, disable the auto-profile creation trigger temporarily
-- (we're migrating existing data, not creating new users)
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;

-- Migrate member data to profiles
INSERT INTO profiles (
  id,
  name,
  email,
  phone,
  emergency_contact,
  birthday,
  profile_photo_path,
  role,
  status,
  is_attending_this_year,
  year_joined,
  years_attended,
  referral_code,
  arrival_date,
  departure_date,
  is_build_week,
  build_arrival_date,
  is_strike,
  dietary_restrictions,
  has_epipen,
  tshirt_size,
  cook_or_clean_preference,
  created_at,
  updated_at
)
SELECT
  auth_user_id,
  name,
  email,
  phone,
  emergency_contact,
  birthday,
  profile_photo_path,
  role,
  status,
  is_attending_this_year,
  year_joined,
  years_attended,
  referral_code,
  arrival_date,
  departure_date,
  is_build_week,
  build_arrival_date,
  is_strike,
  dietary_restrictions,
  has_epipen,
  tshirt_size,
  cook_or_clean_preference,
  created_at,
  updated_at
FROM members
WHERE auth_user_id IS NOT NULL
ON CONFLICT (id) DO NOTHING;

-- Migrate fee tier assignments
INSERT INTO fee_assignments (user_id, year, fee_tier_id, assigned_at)
SELECT
  auth_user_id,
  COALESCE(year_joined, EXTRACT(YEAR FROM created_at)::INT),
  fee_tier_id,
  created_at
FROM members
WHERE auth_user_id IS NOT NULL
  AND fee_tier_id IS NOT NULL
ON CONFLICT (user_id, year) DO NOTHING;

-- Migrate discount code assignments
INSERT INTO discounts_applied (user_id, year, discount_code_id, applied_at)
SELECT
  auth_user_id,
  COALESCE(year_joined, EXTRACT(YEAR FROM created_at)::INT),
  discount_code_id,
  created_at
FROM members
WHERE auth_user_id IS NOT NULL
  AND discount_code_id IS NOT NULL
ON CONFLICT (user_id, year, discount_code_id) DO NOTHING;

-- Re-enable the auto-profile creation trigger
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION handle_new_user();

-- Log orphan members (those without auth_user_id) for manual review
-- These will need to be handled separately, possibly by creating auth users for them
DO $$
DECLARE
  orphan_count INT;
BEGIN
  SELECT COUNT(*) INTO orphan_count FROM members WHERE auth_user_id IS NULL;
  IF orphan_count > 0 THEN
    RAISE NOTICE 'Found % orphan members without auth_user_id. Run SELECT id, name, email FROM members WHERE auth_user_id IS NULL; to review.', orphan_count;
  END IF;
END $$;
