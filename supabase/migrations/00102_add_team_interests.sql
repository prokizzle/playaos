-- Add team_interests column so members can indicate which camp operational
-- areas they're interested in helping with. Values match the existing
-- task_team enum (infrastructure, kitchen, power, water, entertainment,
-- logistics, placement, general).
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS team_interests TEXT[] DEFAULT '{}';
