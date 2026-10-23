-- Migration: Restructure admin teams — FK on profiles, lead on teams, drop join table

-- 1. Add lead to admin_teams
ALTER TABLE admin_teams
  ADD COLUMN lead_user_id UUID REFERENCES profiles(id) ON DELETE SET NULL;

-- 2. Add team FK to profiles
ALTER TABLE profiles
  ADD COLUMN admin_team_id UUID REFERENCES admin_teams(id) ON DELETE SET NULL;

-- 3. Drop admin_title column
-- Must drop and recreate member_current_year view since it selects p.* from profiles
DROP VIEW IF EXISTS member_current_year;

ALTER TABLE profiles
  DROP COLUMN IF EXISTS admin_title;

-- Recreate member_current_year view (now without admin_title)
CREATE VIEW member_current_year AS
SELECT
  p.*,
  cy.year AS camp_year,
  cy.is_build_week, cy.is_strike,
  cy.arrival_date, cy.arrival_time, cy.build_arrival_date,
  cy.transport_mode,
  cy.burner_bus_arrival_date, cy.burner_bus_arrival_time,
  cy.burner_air_arrival_date, cy.burner_air_arrival_time,
  cy.private_plane_arrival_date, cy.private_plane_arrival_time,
  cy.departure_date, cy.departure_time, cy.departure_transport_mode,
  cy.burner_bus_departure_date, cy.burner_bus_departure_time,
  cy.burner_air_departure_date, cy.burner_air_departure_time,
  cy.private_plane_departure_date, cy.private_plane_departure_time,
  cy.ticket_status, cy.ticket_confirmation_number, cy.ticket_notes, cy.has_will_call_ticket,
  cy.wants_bike_rental, cy.bike_type_preference, cy.cook_or_clean_preference,
  cy.container_service, cy.container_item_count, cy.container_shipping_notes,
  (cy.attendance_response = 'attending') AS is_attending_this_year,
  cy.attendance_response
FROM profiles p
LEFT JOIN member_camp_years cy
  ON cy.user_id = p.id AND cy.year = EXTRACT(YEAR FROM CURRENT_DATE)
WHERE p.is_test_account IS NOT TRUE;

-- 4. Backfill new columns from existing admin_team_members data before dropping
-- 4a. Set admin_team_id on profiles using existing memberships
UPDATE profiles p
SET admin_team_id = atm.team_id
FROM admin_team_members atm
WHERE p.id = atm.user_id
  AND p.admin_team_id IS NULL;

-- 4b. Set lead_user_id on admin_teams from rows where role = 'lead'
UPDATE admin_teams t
SET lead_user_id = atm.user_id
FROM admin_team_members atm
WHERE t.id = atm.team_id
  AND atm.role = 'lead'
  AND t.lead_user_id IS NULL;

-- 4c. Drop the old join table (cascades its own RLS policies + indexes)
DROP TABLE IF EXISTS admin_team_members;

-- 5. Index the new FK for fast lookups
CREATE INDEX idx_profiles_admin_team_id ON profiles(admin_team_id);
CREATE INDEX idx_admin_teams_lead_user_id ON admin_teams(lead_user_id);
