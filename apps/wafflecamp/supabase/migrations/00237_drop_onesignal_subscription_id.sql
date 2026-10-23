-- Drop the OneSignal subscription ID column now that push notifications
-- are handled entirely by Expo (expo-notifications) in the mobile app.
--
-- The member_current_year view selects profiles.* (or, in older snapshots,
-- references onesignal_subscription_id explicitly), so we follow the same
-- DROP / ALTER / CREATE pattern used in 00203_admin_teams_v2.sql.
-- No other view, function, or policy depends on member_current_year
-- (verified via pg_depend in production before authoring this change).

DROP VIEW IF EXISTS member_current_year;

ALTER TABLE public.profiles DROP COLUMN IF EXISTS onesignal_subscription_id;

-- Recreate member_current_year view (now without onesignal_subscription_id).
-- Definition mirrors the recreate in 00203_admin_teams_v2.sql so the view's
-- shape stays in sync with the latest authoritative definition.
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
