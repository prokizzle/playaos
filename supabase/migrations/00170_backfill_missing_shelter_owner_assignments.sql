-- Backfill missing owner assignments for shelters created before
-- migration 00169 fixed the RLS policy that was silently blocking
-- owner self-assignment inserts.
INSERT INTO shelter_assignments (shelter_id, user_id, is_owner, status)
SELECT s.id, s.owner_user_id, true, 'confirmed'
FROM shelters s
WHERE NOT EXISTS (
  SELECT 1 FROM shelter_assignments sa
  WHERE sa.shelter_id = s.id
    AND sa.user_id = s.owner_user_id
)
AND s.owner_user_id IS NOT NULL
ON CONFLICT (shelter_id, user_id) DO NOTHING;
