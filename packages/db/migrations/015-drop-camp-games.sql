-- Migration 015: Drop camp games tables
-- Camp Games/Olympics is one camp's specific tradition, not a platform feature.
-- Part of schema cleanup initiative (PLA-149).

BEGIN;

DROP TABLE IF EXISTS camp_games_team_members CASCADE;
DROP TABLE IF EXISTS camp_games_medals CASCADE;
DROP TABLE IF EXISTS camp_games_roles CASCADE;
DROP TABLE IF EXISTS camp_games_teams CASCADE;
DROP TABLE IF EXISTS camp_games_events CASCADE;

COMMIT;
