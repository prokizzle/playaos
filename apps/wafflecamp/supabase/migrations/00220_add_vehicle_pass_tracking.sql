-- WAFW-261: Add vehicle pass tracking to member_camp_years
ALTER TABLE member_camp_years
  ADD COLUMN IF NOT EXISTS vehicle_pass_status text,
  ADD COLUMN IF NOT EXISTS vehicle_pass_confirmation text;

-- Check constraint for valid vehicle pass statuses
ALTER TABLE member_camp_years
  ADD CONSTRAINT member_camp_years_vehicle_pass_status_check
  CHECK (vehicle_pass_status IS NULL OR vehicle_pass_status IN ('need_pass', 'have_pass', 'not_needed'));
