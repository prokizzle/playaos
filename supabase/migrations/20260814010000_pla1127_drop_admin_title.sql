-- PLA-1127 (PLA-88, ADR-078): drop profiles.admin_title — superseded by the
-- structured admin_teams / admin_team_members model. Every application reader was
-- migrated to a computed comma-joined admin_teams label before this migration.
--
-- member_current_year SELECTs the column, so we must drop the view first, drop the column,
-- then recreate the view without it (CREATE OR REPLACE VIEW cannot remove a view column).
-- The view is recreated with the exact column list from the last migration that touched it
-- (20260712030000_pla_947_shift_views_active_year.sql) minus admin_title.
--
-- public.profiles is 37 rows, 2 with admin_title set, in prod (checked 2026-08-14) — the
-- ACCESS EXCLUSIVE lock this takes is momentary.

set lock_timeout = '2s';
set statement_timeout = '20s';

drop view if exists "public"."member_current_year";

-- squawk-ignore ban-drop-column
alter table "public"."profiles" drop column if exists "admin_title";

CREATE OR REPLACE VIEW public.member_current_year WITH (security_invoker = true) AS
  SELECT p.id,
    p.email,
    p.phone,
    p.emergency_contact,
    p.birthday,
    p.profile_photo_path,
    p.role,
    p.status,
    p.year_joined,
    p.referral_code,
    p.dietary_restrictions,
    p.has_epipen,
    p.tshirt_size,
    p.created_at,
    p.updated_at,
    p.shift_capabilities,
    p.admin_roles,
    p.emergency_contact_name,
    p.emergency_contact_relationship,
    p.emergency_contact_phone,
    p.bio,
    p.is_747_alumni,
    p.is_developer,
    p.referred_by_user_id,
    p.playa_name,
    p.home_city,
    p.social_media,
    p.show_socials_in_directory,
    p.email_marketing_opt_in,
    p.sms_opt_in,
    p.whatsapp_opt_in,
    p.marketing_opt_in_at,
    p.marketing_opt_out_at,
    p.admin_notification_prefs,
    p.whatsapp_joined_at,
    p.meownual_acknowledged_at,
    p.bike_rental_interest,
    p.selected_dues_tier,
    p.other_allergies,
    p.team_interests,
    p.first_name,
    p.last_name,
    p.name,
    p.invited_at,
    p.directory_name_display,
    p.push_notification_prefs,
    p.burning_man_before,
    cy.year AS camp_year,
    cy.is_build_week,
    cy.is_strike,
    cy.arrival_date,
    cy.arrival_time,
    cy.build_arrival_date,
    cy.transport_mode,
    cy.burner_bus_arrival_date,
    cy.burner_bus_arrival_time,
    cy.burner_air_arrival_date,
    cy.burner_air_arrival_time,
    cy.private_plane_arrival_date,
    cy.private_plane_arrival_time,
    cy.departure_date,
    cy.departure_time,
    cy.departure_transport_mode,
    cy.burner_bus_departure_date,
    cy.burner_bus_departure_time,
    cy.burner_air_departure_date,
    cy.burner_air_departure_time,
    cy.private_plane_departure_date,
    cy.private_plane_departure_time,
    cy.ticket_status,
    cy.ticket_confirmation_number,
    cy.ticket_notes,
    cy.has_will_call_ticket,
    cy.wants_bike_rental,
    cy.bike_type_preference,
    cy.cook_or_clean_preference,
    cy.container_service,
    cy.container_item_count,
    cy.container_shipping_notes,
    (cy.attendance_response = 'attending'::text) AS is_attending_this_year,
    cy.attendance_response
  FROM profiles p
    LEFT JOIN member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id
      AND cy.year = ( SELECT ac.year
          FROM camp_years ac
         WHERE ac.org_id = p.org_id AND ac.status = 'active'::text
         ORDER BY ac.year DESC
         LIMIT 1);

ALTER VIEW public.member_current_year OWNER TO postgres;

-- SELECT-only: the view joins profiles + member_camp_years (not auto-updatable in Postgres,
-- and there are no INSTEAD OF triggers), so INSERT/UPDATE/DELETE could never actually succeed —
-- GRANT ALL here would be dead privilege, not real write access.
GRANT SELECT ON TABLE public.member_current_year TO anon;
GRANT SELECT ON TABLE public.member_current_year TO authenticated;
GRANT SELECT ON TABLE public.member_current_year TO service_role;
