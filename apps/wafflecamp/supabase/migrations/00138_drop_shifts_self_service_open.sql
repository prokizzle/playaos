-- Remove the self_service_open column from shifts.
-- This feature was never wired to a member-facing UI; only admins assign shifts.
ALTER TABLE shifts DROP COLUMN IF EXISTS self_service_open;
