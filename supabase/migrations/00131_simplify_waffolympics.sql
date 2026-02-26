-- Migration: Simplify camp games to planning-only
-- Removes live event tracking (scores, standings, ego entries)
-- Keeps: teams, events, roles, medal ordering

-- 1. Drop the standings view (depends on camp_games_scores)
DROP VIEW IF EXISTS camp_games_standings;

-- 2. Drop scores table (live tracking, not needed)
DROP TABLE IF EXISTS camp_games_scores CASCADE;

-- 3. Drop ego entries table (physical box ceremony, not digital)
DROP TABLE IF EXISTS camp_games_ego_entries CASCADE;

-- 4. Simplify medals table: remove available/awarded tracking, keep ordering
ALTER TABLE camp_games_medals
  DROP COLUMN IF EXISTS quantity_available,
  DROP COLUMN IF EXISTS quantity_awarded;

-- 5. Drop indexes for removed tables
DROP INDEX IF EXISTS idx_camp_games_scores_event;
DROP INDEX IF EXISTS idx_camp_games_scores_team;
DROP INDEX IF EXISTS idx_camp_games_ego_entries_year;

-- 6. Update comments
COMMENT ON TABLE camp_games_medals IS 'Medal ordering tracker for camp games';
