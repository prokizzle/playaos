-- Add is_test_account flag to profiles for Apple reviewer test accounts.
-- Test accounts are hidden from the member directory and admin member lists.

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS is_test_account BOOLEAN NOT NULL DEFAULT false;

-- Recreate member_current_year view to exclude test accounts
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
  ON cy.user_id = p.id AND cy.year = EXTRACT(YEAR FROM CURRENT_DATE)
WHERE p.is_test_account IS NOT TRUE;
