-- Migration: Simplify WaffOlympics to planning-only
-- Removes live event tracking (scores, standings, ego entries)
-- Keeps: teams, events, roles, medal ordering

-- 1. Drop the standings view (depends on waffolympics_scores)
DROP VIEW IF EXISTS waffolympics_standings;

-- 2. Drop scores table (live tracking, not needed)
DROP TABLE IF EXISTS waffolympics_scores CASCADE;

-- 3. Drop ego entries table (physical box ceremony, not digital)
DROP TABLE IF EXISTS waffolympics_ego_entries CASCADE;

-- 4. Simplify medals table: remove available/awarded tracking, keep ordering
ALTER TABLE waffolympics_medals
  DROP COLUMN IF EXISTS quantity_available,
  DROP COLUMN IF EXISTS quantity_awarded;

-- 5. Drop indexes for removed tables
DROP INDEX IF EXISTS idx_waffolympics_scores_event;
DROP INDEX IF EXISTS idx_waffolympics_scores_team;
DROP INDEX IF EXISTS idx_ego_entries_year;

-- 6. Update comments
COMMENT ON TABLE waffolympics_medals IS 'Medal ordering tracker for WaffOlympics';
