-- Drop tables and enums for features removed in WAFW-254:
-- Budget, Vendors, Inventory, Tasks, Shopping, Kitchen,
-- Caravans, Check-In, Chat Groups, WaffOlympics, Admin Teams

-- =============================================================
-- 1. Remove from realtime publication + drop views
-- =============================================================
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'checkin_log'
  ) THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE checkin_log;
  END IF;
END $$;
DROP VIEW IF EXISTS inventory_shopping_list;

-- =============================================================
-- 2. Drop profiles.admin_team_id FK + column (circular FK)
-- =============================================================
ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_admin_team_id_fkey;
DROP INDEX IF EXISTS idx_profiles_admin_team_id;
ALTER TABLE profiles DROP COLUMN IF EXISTS admin_team_id CASCADE;

-- =============================================================
-- 3. Drop tables (CASCADE handles dependent views)
-- =============================================================

-- WaffOlympics
DROP TABLE IF EXISTS waffolympics_medals CASCADE;
DROP TABLE IF EXISTS waffolympics_roles CASCADE;
DROP TABLE IF EXISTS waffolympics_team_members CASCADE;
DROP TABLE IF EXISTS waffolympics_events CASCADE;
DROP TABLE IF EXISTS waffolympics_teams CASCADE;

-- Caravans
DROP TABLE IF EXISTS caravan_vehicles CASCADE;
DROP TABLE IF EXISTS caravans CASCADE;

-- Tasks (both tables + dependent views like overdue_tasks, tasks_by_phase, etc.)
DROP TABLE IF EXISTS task_comments CASCADE;
DROP TABLE IF EXISTS summer_camp_task_signups CASCADE;
DROP TABLE IF EXISTS summer_camp_tasks CASCADE;
DROP TABLE IF EXISTS tasks CASCADE;

-- Budget/Vendors
DROP TABLE IF EXISTS budget_items CASCADE;
DROP TABLE IF EXISTS vendor_payments CASCADE;
DROP TABLE IF EXISTS vendor_quotes CASCADE;
DROP TABLE IF EXISTS vendors CASCADE;

-- Inventory
DROP TABLE IF EXISTS inventory_transactions CASCADE;
DROP TABLE IF EXISTS inventory_items CASCADE;

-- Kitchen
DROP TABLE IF EXISTS menu_ingredients CASCADE;
DROP TABLE IF EXISTS kitchen_daily_notes CASCADE;

-- Check-in
DROP TABLE IF EXISTS checkin_log CASCADE;

-- Chat groups
DROP TABLE IF EXISTS chat_group_access_logs CASCADE;
DROP TABLE IF EXISTS chat_group_invitations CASCADE;
DROP TABLE IF EXISTS chat_groups CASCADE;

-- Admin teams
DROP TABLE IF EXISTS admin_teams CASCADE;

-- =============================================================
-- 4. Drop enums
-- =============================================================
DROP TYPE IF EXISTS budget_category CASCADE;
DROP TYPE IF EXISTS inventory_category CASCADE;
DROP TYPE IF EXISTS inventory_condition CASCADE;
DROP TYPE IF EXISTS inventory_location CASCADE;
DROP TYPE IF EXISTS inventory_usage_category CASCADE;
DROP TYPE IF EXISTS task_phase CASCADE;
DROP TYPE IF EXISTS task_priority CASCADE;
DROP TYPE IF EXISTS task_status CASCADE;
DROP TYPE IF EXISTS task_team CASCADE;
DROP TYPE IF EXISTS vendor_service_type CASCADE;
