-- Migration 001: Add organizations table and org_id to all tables
-- Part of Supabase → Neon migration (Task 0.2)
--
-- This migration:
-- 1. Creates the organizations table for multi-tenancy
-- 2. Seeds a default organization
-- 3. Adds org_id (with FK + index) to every existing table
-- 4. Adds clerk_user_id to profiles for Clerk auth integration

-- ============================================================================
-- 1. Create organizations table
-- ============================================================================
CREATE TABLE organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clerk_org_id TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  settings JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- ============================================================================
-- 2. Seed default organization
-- ============================================================================
INSERT INTO organizations (id, clerk_org_id, name, slug)
VALUES (
  '00000000-0000-0000-0000-000000000001',
  'org_seed',
  'Default Organization',
  'default'
);

-- ============================================================================
-- 3. Add org_id column to every table
--    For each table: ADD COLUMN → UPDATE to seed → SET NOT NULL → CREATE INDEX
-- ============================================================================

-- admin_google_tokens
ALTER TABLE admin_google_tokens ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE admin_google_tokens SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE admin_google_tokens ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_admin_google_tokens_org ON admin_google_tokens USING btree (org_id);

-- admin_team_members
ALTER TABLE admin_team_members ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE admin_team_members SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE admin_team_members ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_admin_team_members_org ON admin_team_members USING btree (org_id);

-- admin_teams
ALTER TABLE admin_teams ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE admin_teams SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE admin_teams ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_admin_teams_org ON admin_teams USING btree (org_id);

-- application_audit_logs
ALTER TABLE application_audit_logs ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE application_audit_logs SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE application_audit_logs ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_application_audit_logs_org ON application_audit_logs USING btree (org_id);

-- application_messages
ALTER TABLE application_messages ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE application_messages SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE application_messages ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_application_messages_org ON application_messages USING btree (org_id);

-- applications
ALTER TABLE applications ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE applications SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE applications ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_applications_org ON applications USING btree (org_id);

-- availability_overrides
ALTER TABLE availability_overrides ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE availability_overrides SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE availability_overrides ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_availability_overrides_org ON availability_overrides USING btree (org_id);

-- bike_inventory
ALTER TABLE bike_inventory ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE bike_inventory SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE bike_inventory ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_bike_inventory_org ON bike_inventory USING btree (org_id);

-- bike_rentals
ALTER TABLE bike_rentals ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE bike_rentals SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE bike_rentals ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_bike_rentals_org ON bike_rentals USING btree (org_id);

-- bike_types
ALTER TABLE bike_types ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE bike_types SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE bike_types ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_bike_types_org ON bike_types USING btree (org_id);

-- booking_links
ALTER TABLE booking_links ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE booking_links SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE booking_links ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_booking_links_org ON booking_links USING btree (org_id);

-- budget_items
ALTER TABLE budget_items ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE budget_items SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE budget_items ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_budget_items_org ON budget_items USING btree (org_id);

-- campaign_email_logs
ALTER TABLE campaign_email_logs ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE campaign_email_logs SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE campaign_email_logs ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_campaign_email_logs_org ON campaign_email_logs USING btree (org_id);

-- campaigns
ALTER TABLE campaigns ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE campaigns SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE campaigns ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_campaigns_org ON campaigns USING btree (org_id);

-- camp_games_events
ALTER TABLE camp_games_events ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE camp_games_events SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE camp_games_events ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_camp_games_events_org ON camp_games_events USING btree (org_id);

-- camp_games_medals
ALTER TABLE camp_games_medals ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE camp_games_medals SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE camp_games_medals ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_camp_games_medals_org ON camp_games_medals USING btree (org_id);

-- camp_games_roles
ALTER TABLE camp_games_roles ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE camp_games_roles SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE camp_games_roles ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_camp_games_roles_org ON camp_games_roles USING btree (org_id);

-- camp_games_team_members
ALTER TABLE camp_games_team_members ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE camp_games_team_members SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE camp_games_team_members ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_camp_games_team_members_org ON camp_games_team_members USING btree (org_id);

-- camp_games_teams
ALTER TABLE camp_games_teams ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE camp_games_teams SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE camp_games_teams ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_camp_games_teams_org ON camp_games_teams USING btree (org_id);

-- camp_history
ALTER TABLE camp_history ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE camp_history SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE camp_history ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_camp_history_org ON camp_history USING btree (org_id);

-- camp_settings
ALTER TABLE camp_settings ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE camp_settings SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE camp_settings ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_camp_settings_org ON camp_settings USING btree (org_id);

-- camp_years
ALTER TABLE camp_years ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE camp_years SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE camp_years ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_camp_years_org ON camp_years USING btree (org_id);

-- caravans
ALTER TABLE caravans ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE caravans SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE caravans ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_caravans_org ON caravans USING btree (org_id);

-- caravan_vehicles
ALTER TABLE caravan_vehicles ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE caravan_vehicles SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE caravan_vehicles ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_caravan_vehicles_org ON caravan_vehicles USING btree (org_id);

-- chat_group_access_logs
ALTER TABLE chat_group_access_logs ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE chat_group_access_logs SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE chat_group_access_logs ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_chat_group_access_logs_org ON chat_group_access_logs USING btree (org_id);

-- chat_group_invitations
ALTER TABLE chat_group_invitations ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE chat_group_invitations SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE chat_group_invitations ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_chat_group_invitations_org ON chat_group_invitations USING btree (org_id);

-- chat_groups
ALTER TABLE chat_groups ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE chat_groups SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE chat_groups ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_chat_groups_org ON chat_groups USING btree (org_id);

-- checkin_log
ALTER TABLE checkin_log ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE checkin_log SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE checkin_log ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_checkin_log_org ON checkin_log USING btree (org_id);

-- checklist_categories
ALTER TABLE checklist_categories ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE checklist_categories SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE checklist_categories ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_checklist_categories_org ON checklist_categories USING btree (org_id);

-- checklist_items
ALTER TABLE checklist_items ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE checklist_items SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE checklist_items ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_checklist_items_org ON checklist_items USING btree (org_id);

-- device_tokens
ALTER TABLE device_tokens ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE device_tokens SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE device_tokens ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_device_tokens_org ON device_tokens USING btree (org_id);

-- discount_codes
ALTER TABLE discount_codes ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE discount_codes SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE discount_codes ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_discount_codes_org ON discount_codes USING btree (org_id);

-- discounts_applied
ALTER TABLE discounts_applied ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE discounts_applied SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE discounts_applied ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_discounts_applied_org ON discounts_applied USING btree (org_id);

-- document_reminders
ALTER TABLE document_reminders ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE document_reminders SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE document_reminders ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_document_reminders_org ON document_reminders USING btree (org_id);

-- document_signatures
ALTER TABLE document_signatures ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE document_signatures SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE document_signatures ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_document_signatures_org ON document_signatures USING btree (org_id);

-- documents
ALTER TABLE documents ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE documents SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE documents ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_documents_org ON documents USING btree (org_id);

-- dues_payments
ALTER TABLE dues_payments ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE dues_payments SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE dues_payments ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_dues_payments_org ON dues_payments USING btree (org_id);

-- email_broadcast_recipients
ALTER TABLE email_broadcast_recipients ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE email_broadcast_recipients SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE email_broadcast_recipients ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_email_broadcast_recipients_org ON email_broadcast_recipients USING btree (org_id);

-- email_broadcasts
ALTER TABLE email_broadcasts ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE email_broadcasts SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE email_broadcasts ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_email_broadcasts_org ON email_broadcasts USING btree (org_id);

-- email_filter_presets
ALTER TABLE email_filter_presets ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE email_filter_presets SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE email_filter_presets ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_email_filter_presets_org ON email_filter_presets USING btree (org_id);

-- email_logs
ALTER TABLE email_logs ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE email_logs SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE email_logs ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_email_logs_org ON email_logs USING btree (org_id);

-- fee_assignments
ALTER TABLE fee_assignments ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE fee_assignments SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE fee_assignments ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_fee_assignments_org ON fee_assignments USING btree (org_id);

-- fee_tiers
ALTER TABLE fee_tiers ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE fee_tiers SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE fee_tiers ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_fee_tiers_org ON fee_tiers USING btree (org_id);

-- givebutter_widgets
ALTER TABLE givebutter_widgets ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE givebutter_widgets SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE givebutter_widgets ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_givebutter_widgets_org ON givebutter_widgets USING btree (org_id);

-- important_dates
ALTER TABLE important_dates ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE important_dates SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE important_dates ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_important_dates_org ON important_dates USING btree (org_id);

-- interview_bookings
ALTER TABLE interview_bookings ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE interview_bookings SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE interview_bookings ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_interview_bookings_org ON interview_bookings USING btree (org_id);

-- interviewer_availability
ALTER TABLE interviewer_availability ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE interviewer_availability SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE interviewer_availability ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_interviewer_availability_org ON interviewer_availability USING btree (org_id);

-- interviewers
ALTER TABLE interviewers ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE interviewers SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE interviewers ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_interviewers_org ON interviewers USING btree (org_id);

-- inventory_audit_logs
ALTER TABLE inventory_audit_logs ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE inventory_audit_logs SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE inventory_audit_logs ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_inventory_audit_logs_org ON inventory_audit_logs USING btree (org_id);

-- inventory_items
ALTER TABLE inventory_items ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE inventory_items SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE inventory_items ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_inventory_items_org ON inventory_items USING btree (org_id);

-- inventory_transactions
ALTER TABLE inventory_transactions ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE inventory_transactions SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE inventory_transactions ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_inventory_transactions_org ON inventory_transactions USING btree (org_id);

-- kitchen_daily_notes
ALTER TABLE kitchen_daily_notes ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE kitchen_daily_notes SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE kitchen_daily_notes ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_kitchen_daily_notes_org ON kitchen_daily_notes USING btree (org_id);

-- listing_flags
ALTER TABLE listing_flags ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE listing_flags SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE listing_flags ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_listing_flags_org ON listing_flags USING btree (org_id);

-- listing_images
ALTER TABLE listing_images ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE listing_images SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE listing_images ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_listing_images_org ON listing_images USING btree (org_id);

-- listing_replies
ALTER TABLE listing_replies ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE listing_replies SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE listing_replies ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_listing_replies_org ON listing_replies USING btree (org_id);

-- listings
ALTER TABLE listings ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE listings SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE listings ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_listings_org ON listings USING btree (org_id);

-- meeting_date_options
ALTER TABLE meeting_date_options ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE meeting_date_options SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE meeting_date_options ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_meeting_date_options_org ON meeting_date_options USING btree (org_id);

-- meeting_rsvps
ALTER TABLE meeting_rsvps ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE meeting_rsvps SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE meeting_rsvps ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_meeting_rsvps_org ON meeting_rsvps USING btree (org_id);

-- meetings
ALTER TABLE meetings ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE meetings SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE meetings ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_meetings_org ON meetings USING btree (org_id);

-- member_camp_years
ALTER TABLE member_camp_years ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE member_camp_years SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE member_camp_years ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_member_camp_years_org ON member_camp_years USING btree (org_id);

-- member_checklist_progress
ALTER TABLE member_checklist_progress ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE member_checklist_progress SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE member_checklist_progress ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_member_checklist_progress_org ON member_checklist_progress USING btree (org_id);

-- member_custom_checklist_items
ALTER TABLE member_custom_checklist_items ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE member_custom_checklist_items SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE member_custom_checklist_items ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_member_custom_checklist_items_org ON member_custom_checklist_items USING btree (org_id);

-- member_custom_packing_items
ALTER TABLE member_custom_packing_items ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE member_custom_packing_items SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE member_custom_packing_items ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_member_custom_packing_items_org ON member_custom_packing_items USING btree (org_id);

-- member_packing_items
ALTER TABLE member_packing_items ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE member_packing_items SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE member_packing_items ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_member_packing_items_org ON member_packing_items USING btree (org_id);

-- member_tag_assignments
ALTER TABLE member_tag_assignments ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE member_tag_assignments SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE member_tag_assignments ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_member_tag_assignments_org ON member_tag_assignments USING btree (org_id);

-- member_tags
ALTER TABLE member_tags ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE member_tags SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE member_tags ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_member_tags_org ON member_tags USING btree (org_id);

-- members_backup
ALTER TABLE members_backup ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE members_backup SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE members_backup ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_members_backup_org ON members_backup USING btree (org_id);

-- menu_ingredients
ALTER TABLE menu_ingredients ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE menu_ingredients SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE menu_ingredients ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_menu_ingredients_org ON menu_ingredients USING btree (org_id);

-- menu_items
ALTER TABLE menu_items ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE menu_items SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE menu_items ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_menu_items_org ON menu_items USING btree (org_id);

-- notification_log
ALTER TABLE notification_log ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE notification_log SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE notification_log ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_notification_log_org ON notification_log USING btree (org_id);

-- packing_list_categories
ALTER TABLE packing_list_categories ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE packing_list_categories SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE packing_list_categories ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_packing_list_categories_org ON packing_list_categories USING btree (org_id);

-- packing_list_items
ALTER TABLE packing_list_items ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE packing_list_items SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE packing_list_items ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_packing_list_items_org ON packing_list_items USING btree (org_id);

-- payments
ALTER TABLE payments ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE payments SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE payments ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_payments_org ON payments USING btree (org_id);

-- phone_verifications
ALTER TABLE phone_verifications ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE phone_verifications SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE phone_verifications ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_phone_verifications_org ON phone_verifications USING btree (org_id);

-- playa_resources
ALTER TABLE playa_resources ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE playa_resources SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE playa_resources ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_playa_resources_org ON playa_resources USING btree (org_id);

-- pricing_windows
ALTER TABLE pricing_windows ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE pricing_windows SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE pricing_windows ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_pricing_windows_org ON pricing_windows USING btree (org_id);

-- profile_edit_logs
ALTER TABLE profile_edit_logs ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE profile_edit_logs SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE profile_edit_logs ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_profile_edit_logs_org ON profile_edit_logs USING btree (org_id);

-- profiles
ALTER TABLE profiles ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE profiles SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE profiles ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_profiles_org ON profiles USING btree (org_id);

-- push_logs
ALTER TABLE push_logs ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE push_logs SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE push_logs ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_push_logs_org ON push_logs USING btree (org_id);

-- push_queue
ALTER TABLE push_queue ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE push_queue SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE push_queue ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_push_queue_org ON push_queue USING btree (org_id);

-- push_settings
ALTER TABLE push_settings ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE push_settings SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE push_settings ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_push_settings_org ON push_settings USING btree (org_id);

-- rideshare_offers
ALTER TABLE rideshare_offers ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE rideshare_offers SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE rideshare_offers ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_rideshare_offers_org ON rideshare_offers USING btree (org_id);

-- rideshare_passengers
ALTER TABLE rideshare_passengers ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE rideshare_passengers SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE rideshare_passengers ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_rideshare_passengers_org ON rideshare_passengers USING btree (org_id);

-- rideshare_requests
ALTER TABLE rideshare_requests ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE rideshare_requests SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE rideshare_requests ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_rideshare_requests_org ON rideshare_requests USING btree (org_id);

-- sap_allocations
ALTER TABLE sap_allocations ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE sap_allocations SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE sap_allocations ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_sap_allocations_org ON sap_allocations USING btree (org_id);

-- sap_assignments
ALTER TABLE sap_assignments ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE sap_assignments SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE sap_assignments ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_sap_assignments_org ON sap_assignments USING btree (org_id);

-- sap_day_allocations
ALTER TABLE sap_day_allocations ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE sap_day_allocations SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE sap_day_allocations ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_sap_day_allocations_org ON sap_day_allocations USING btree (org_id);

-- scholarships
ALTER TABLE scholarships ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE scholarships SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE scholarships ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_scholarships_org ON scholarships USING btree (org_id);

-- segment_templates
ALTER TABLE segment_templates ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE segment_templates SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE segment_templates ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_segment_templates_org ON segment_templates USING btree (org_id);

-- shelter_assignments
ALTER TABLE shelter_assignments ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE shelter_assignments SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE shelter_assignments ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_shelter_assignments_org ON shelter_assignments USING btree (org_id);

-- shelters
ALTER TABLE shelters ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE shelters SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE shelters ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_shelters_org ON shelters USING btree (org_id);

-- shift_signups
ALTER TABLE shift_signups ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE shift_signups SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE shift_signups ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_shift_signups_org ON shift_signups USING btree (org_id);

-- shift_types
ALTER TABLE shift_types ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE shift_types SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE shift_types ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_shift_types_org ON shift_types USING btree (org_id);

-- shifts
ALTER TABLE shifts ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE shifts SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE shifts ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_shifts_org ON shifts USING btree (org_id);

-- summer_camp_events
ALTER TABLE summer_camp_events ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE summer_camp_events SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE summer_camp_events ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_summer_camp_events_org ON summer_camp_events USING btree (org_id);

-- summer_camp_rsvps
ALTER TABLE summer_camp_rsvps ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE summer_camp_rsvps SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE summer_camp_rsvps ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_summer_camp_rsvps_org ON summer_camp_rsvps USING btree (org_id);

-- summer_camp_task_signups
ALTER TABLE summer_camp_task_signups ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE summer_camp_task_signups SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE summer_camp_task_signups ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_summer_camp_task_signups_org ON summer_camp_task_signups USING btree (org_id);

-- summer_camp_tasks
ALTER TABLE summer_camp_tasks ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE summer_camp_tasks SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE summer_camp_tasks ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_summer_camp_tasks_org ON summer_camp_tasks USING btree (org_id);

-- task_comments
ALTER TABLE task_comments ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE task_comments SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE task_comments ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_task_comments_org ON task_comments USING btree (org_id);

-- tasks
ALTER TABLE tasks ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE tasks SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE tasks ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_tasks_org ON tasks USING btree (org_id);

-- user_profiles
ALTER TABLE user_profiles ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE user_profiles SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE user_profiles ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_user_profiles_org ON user_profiles USING btree (org_id);

-- vendor_payments
ALTER TABLE vendor_payments ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE vendor_payments SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE vendor_payments ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_vendor_payments_org ON vendor_payments USING btree (org_id);

-- vendor_quotes
ALTER TABLE vendor_quotes ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE vendor_quotes SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE vendor_quotes ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_vendor_quotes_org ON vendor_quotes USING btree (org_id);

-- vendors
ALTER TABLE vendors ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE vendors SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE vendors ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_vendors_org ON vendors USING btree (org_id);

-- webhook_logs
ALTER TABLE webhook_logs ADD COLUMN org_id UUID REFERENCES organizations(id);
UPDATE webhook_logs SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE webhook_logs ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_webhook_logs_org ON webhook_logs USING btree (org_id);

-- ============================================================================
-- 4. Add clerk_user_id to profiles for Clerk auth integration
-- ============================================================================
ALTER TABLE profiles ADD COLUMN clerk_user_id TEXT UNIQUE;
