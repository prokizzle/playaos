-- PLA-947 (slice of PLA-945): shift_eligibility_pool / shift_gap_members / member_current_year
-- filtered member_camp_years by cy.year = EXTRACT(year FROM CURRENT_DATE) (server calendar year),
-- so off-season / future-year setups (and any org whose active year != the server clock) saw wrong
-- or empty data. Key each off the org's active camp year via a camp_years active join
-- (cy.year = active_cy.year), matching PLA-942/944/946. shift_eligibility_pool additionally gains
-- org scoping (it previously CROSS JOINed profiles to shifts with no tenant filter at all).
set lock_timeout = '2s';
set statement_timeout = '60s';

-- security_invoker: these views are owned by postgres and granted to anon/authenticated. Without
-- it they run security-definer and bypass table RLS (a cross-tenant read via PostgREST). They drive
-- from profiles (RLS-enabled), so security_invoker scopes callers to their own org; service_role
-- (dbAdmin) bypasses RLS regardless, so server reads are unaffected.
CREATE OR REPLACE VIEW public.shift_eligibility_pool WITH (security_invoker = true) AS
  SELECT s.id AS shift_id,
    s.shift_date,
    st.name AS shift_type,
    p.id AS profile_id,
    p.name AS member_name,
    CASE
      WHEN cy.arrival_date IS NULL OR cy.departure_date IS NULL THEN false
      WHEN s.shift_date >= cy.arrival_date AND s.shift_date <= cy.departure_date THEN true
      ELSE false
    END AS is_eligible
  FROM profiles p
    JOIN member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id
    JOIN camp_years active_cy ON active_cy.org_id = p.org_id AND active_cy.status = 'active'::text AND cy.year = active_cy.year
    JOIN shifts s ON s.org_id = p.org_id AND s.year = active_cy.year
    JOIN shift_types st ON st.id = s.shift_type_id AND st.org_id = s.org_id
  WHERE p.role = ANY (ARRAY['member'::text, 'admin'::text])
  ORDER BY s.shift_date, st.name, p.name;

-- Gap = active members with no non-cancelled signup for a shift in the active camp year. The signup
-- checks are scoped to the org + active-year shifts and use canceled_at (the table has no 'cancelled'
-- status value — the constraint only allows signed_up/confirmed/completed/no_show — so the old
-- status <> 'cancelled' filter was a no-op that also ignored prior years / other orgs).
CREATE OR REPLACE VIEW public.shift_gap_members WITH (security_invoker = true) AS
  SELECT p.id AS user_id,
    p.name,
    p.email,
    p.phone,
    cy.arrival_date,
    cy.departure_date,
    (cy.departure_date - cy.arrival_date) AS days_attending,
    sc.shift_count
  FROM profiles p
    JOIN member_camp_years cy ON cy.user_id = p.id AND cy.org_id = p.org_id
    JOIN camp_years active_cy ON active_cy.org_id = p.org_id AND active_cy.status = 'active'::text AND cy.year = active_cy.year
    CROSS JOIN LATERAL ( SELECT count(*) AS shift_count
        FROM shift_signups ss
          JOIN shifts sh ON sh.id = ss.shift_id AND sh.org_id = p.org_id AND sh.year = active_cy.year
       WHERE ss.user_id = p.id AND ss.org_id = p.org_id AND ss.canceled_at IS NULL) sc
  WHERE p.role = ANY (ARRAY['member'::text, 'admin'::text])
    AND p.status = 'active'::text
    AND cy.arrival_date IS NOT NULL
    AND cy.departure_date IS NOT NULL
    AND sc.shift_count = 0
  ORDER BY p.name;

-- member_current_year keeps its LEFT JOIN (a profile with no active-year record still shows, with
-- null cy fields) and its security_invoker + grants. Key the join to the org's active camp year via
-- a scalar camp_years subquery so LEFT semantics survive. camp_years has an org-scoped RLS SELECT
-- policy (camp_years_select_org: org_id = current_org_id()); under security_invoker this view already
-- restricts profiles to the caller's own org, so p.org_id = current_org_id() and the subquery resolves
-- the caller's active year (service_role / dbAdmin bypasses RLS). CREATE OR REPLACE preserves the
-- existing grants; the reloption is respecified so security_invoker is not reset.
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
    p.admin_title,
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
