-- Migration 014: Drop 7 tables with no runtime references
-- These tables have no runtime/hand-written references in application code.
-- Generated artifacts (schema.ts, relations.ts) updated alongside this migration.
-- Part of schema cleanup initiative (PLA-148).

BEGIN;

DROP TABLE IF EXISTS user_profiles CASCADE;
DROP TABLE IF EXISTS members_backup CASCADE;
DROP TABLE IF EXISTS camp_history CASCADE;
DROP TABLE IF EXISTS segment_templates CASCADE;
DROP TABLE IF EXISTS email_filter_presets CASCADE;
DROP TABLE IF EXISTS campaign_email_logs CASCADE;
DROP TABLE IF EXISTS campaigns CASCADE;

COMMIT;
