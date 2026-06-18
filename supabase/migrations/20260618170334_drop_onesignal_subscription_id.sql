-- PLA-816: drop profiles.onesignal_subscription_id (OneSignal removed — PLA-532 / ADR-038).
--
-- member_current_year SELECTs the column, so we must drop the view first, drop the column,
-- then recreate the view without it (CREATE OR REPLACE VIEW cannot remove a view column).
-- The view is recreated with the exact original column list minus onesignal_subscription_id.
-- It is recreated WITH (security_invoker = true) so RLS on profiles/member_camp_years is
-- enforced for API callers (the original view ran as owner and bypassed RLS).

set lock_timeout = '2s';
set statement_timeout = '20s';

drop view if exists "public"."member_current_year";

-- The column drop cascades to idx_profiles_onesignal_id (the index is defined on it), so no
-- explicit DROP INDEX is needed. ban-drop-column is intentional: the column is unused (PLA-532
-- removed every read) and the code ships ahead of this migration.
-- squawk-ignore ban-drop-column
alter table "public"."profiles" drop column if exists "onesignal_subscription_id";

create view "public"."member_current_year" with (security_invoker = true) as
 select "p"."id",
    "p"."email",
    "p"."phone",
    "p"."emergency_contact",
    "p"."birthday",
    "p"."profile_photo_path",
    "p"."role",
    "p"."status",
    "p"."year_joined",
    "p"."referral_code",
    "p"."dietary_restrictions",
    "p"."has_epipen",
    "p"."tshirt_size",
    "p"."created_at",
    "p"."updated_at",
    "p"."shift_capabilities",
    "p"."admin_roles",
    "p"."emergency_contact_name",
    "p"."emergency_contact_relationship",
    "p"."emergency_contact_phone",
    "p"."admin_title",
    "p"."bio",
    "p"."is_747_alumni",
    "p"."is_developer",
    "p"."referred_by_user_id",
    "p"."playa_name",
    "p"."home_city",
    "p"."social_media",
    "p"."show_socials_in_directory",
    "p"."email_marketing_opt_in",
    "p"."sms_opt_in",
    "p"."whatsapp_opt_in",
    "p"."marketing_opt_in_at",
    "p"."marketing_opt_out_at",
    "p"."admin_notification_prefs",
    "p"."whatsapp_joined_at",
    "p"."meownual_acknowledged_at",
    "p"."bike_rental_interest",
    "p"."selected_dues_tier",
    "p"."other_allergies",
    "p"."team_interests",
    "p"."first_name",
    "p"."last_name",
    "p"."name",
    "p"."invited_at",
    "p"."directory_name_display",
    "p"."push_notification_prefs",
    "p"."burning_man_before",
    "cy"."year" AS "camp_year",
    "cy"."is_build_week",
    "cy"."is_strike",
    "cy"."arrival_date",
    "cy"."arrival_time",
    "cy"."build_arrival_date",
    "cy"."transport_mode",
    "cy"."burner_bus_arrival_date",
    "cy"."burner_bus_arrival_time",
    "cy"."burner_air_arrival_date",
    "cy"."burner_air_arrival_time",
    "cy"."private_plane_arrival_date",
    "cy"."private_plane_arrival_time",
    "cy"."departure_date",
    "cy"."departure_time",
    "cy"."departure_transport_mode",
    "cy"."burner_bus_departure_date",
    "cy"."burner_bus_departure_time",
    "cy"."burner_air_departure_date",
    "cy"."burner_air_departure_time",
    "cy"."private_plane_departure_date",
    "cy"."private_plane_departure_time",
    "cy"."ticket_status",
    "cy"."ticket_confirmation_number",
    "cy"."ticket_notes",
    "cy"."has_will_call_ticket",
    "cy"."wants_bike_rental",
    "cy"."bike_type_preference",
    "cy"."cook_or_clean_preference",
    "cy"."container_service",
    "cy"."container_item_count",
    "cy"."container_shipping_notes",
    ("cy"."attendance_response" = 'attending') AS "is_attending_this_year",
    "cy"."attendance_response"
   FROM ("public"."profiles" "p"
     LEFT JOIN "public"."member_camp_years" "cy" ON ((("cy"."user_id" = "p"."id") AND (("cy"."year")::numeric = EXTRACT(year FROM CURRENT_DATE)))));

alter view "public"."member_current_year" owner to "postgres";

grant all on table "public"."member_current_year" to "anon";
grant all on table "public"."member_current_year" to "authenticated";
grant all on table "public"."member_current_year" to "service_role";
