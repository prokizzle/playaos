-- Add burning_man_before flag to profiles for first-timer detection.
-- Previously, checklist & playa pages used years_attended.length === 0
-- as a proxy, but years_attended tracks CAMP attendance, not Burning Man.
-- The application form already collects burning_man_before on the
-- applications table — this brings it to profiles where member pages
-- can query it directly.

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS burning_man_before boolean;

-- Backfill from the most recent application per user
UPDATE profiles p
SET burning_man_before = a.burning_man_before
FROM (
  SELECT DISTINCT ON (user_id) user_id, burning_man_before
  FROM applications
  WHERE burning_man_before IS NOT NULL
  ORDER BY user_id, created_at DESC
) a
WHERE p.id = a.user_id
  AND p.burning_man_before IS NULL;
