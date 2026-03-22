-- Migration 016: Remove gold-plated features from original camp fork
-- Summer Camp, Rideshare, Caravans, Chat Groups — not platform features.
-- Also drops will_call_rides view (depends on rideshare_offers).
-- Adds replacement fields for precomp, deposits, and group chat.
-- Part of schema cleanup initiative (PLA-150).

BEGIN;

-- Drop dependent view first
DROP VIEW IF EXISTS will_call_rides CASCADE;

-- Summer Camp (4 tables)
DROP TABLE IF EXISTS summer_camp_task_signups CASCADE;
DROP TABLE IF EXISTS summer_camp_tasks CASCADE;
DROP TABLE IF EXISTS summer_camp_rsvps CASCADE;
DROP TABLE IF EXISTS summer_camp_events CASCADE;

-- Rideshare (3 tables)
DROP TABLE IF EXISTS rideshare_passengers CASCADE;
DROP TABLE IF EXISTS rideshare_requests CASCADE;
DROP TABLE IF EXISTS rideshare_offers CASCADE;

-- Caravans (2 tables)
DROP TABLE IF EXISTS caravan_vehicles CASCADE;
DROP TABLE IF EXISTS caravans CASCADE;

-- Chat Groups (3 tables)
DROP TABLE IF EXISTS chat_group_access_logs CASCADE;
DROP TABLE IF EXISTS chat_group_invitations CASCADE;
DROP TABLE IF EXISTS chat_groups CASCADE;

-- Replacement fields: precomp and deposits on member_camp_years
ALTER TABLE member_camp_years
  ADD COLUMN IF NOT EXISTS precomp_attending boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS precomp_dates jsonb DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS deposit_amount numeric(10, 2),
  ADD COLUMN IF NOT EXISTS deposit_status text DEFAULT 'none'
    CHECK (deposit_status IN ('none', 'held', 'returned', 'forfeited'));

-- Note: group chat config (group_chat_url, group_chat_instructions) should be
-- seeded as camp_settings key/value entries per-org during org creation/onboarding,
-- not as a migration (camp_settings requires org_id).

COMMIT;
