-- PLA-585: Add vehicle_pass_status enum + column to member_camp_years.
-- Vehicle passes are individually purchased (like tickets), not camp-allocated (unlike SAPs).
-- Pattern: mirrors ticket_status — per-member dropdown, no allocation tables.

DO $$ BEGIN
  CREATE TYPE vehicle_pass_status AS ENUM ('need_pass', 'have_pass');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE member_camp_years
  ADD COLUMN IF NOT EXISTS vehicle_pass_status vehicle_pass_status;

CREATE INDEX IF NOT EXISTS idx_member_camp_years_vehicle_pass
  ON member_camp_years USING btree (vehicle_pass_status)
  WHERE vehicle_pass_status IS NOT NULL;
