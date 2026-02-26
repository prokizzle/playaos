-- WAFW-108 Multi-state attendance response on member_camp_years
-- Adds attendance_response column and updates member_current_year view
-- so that "attending" is explicit instead of implied by row existence.

-- 1. Add attendance_response column
ALTER TABLE member_camp_years
  ADD COLUMN IF NOT EXISTS attendance_response TEXT
  CHECK (attendance_response IN ('attending', 'not_attending', 'undecided'));

-- 2. Backfill existing rows
-- Historically, any member_camp_years row implied the member was attending
-- that year. To preserve that behavior, mark all existing rows as attending
-- unless explicitly set otherwise in the future.
UPDATE member_camp_years
SET attendance_response = 'attending'
WHERE attendance_response IS NULL;

-- 3. Recreate member_current_year view to use attendance_response
DROP VIEW IF EXISTS member_current_year;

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
  ON cy.user_id = p.id AND cy.year = EXTRACT(YEAR FROM CURRENT_DATE);
