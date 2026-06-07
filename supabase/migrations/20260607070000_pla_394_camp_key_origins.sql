-- PLA-394: Add allowed_embed_origins to camp_keys + tighten RLS policy.
-- Restricts which origins can receive embed auth tokens via postMessage.
-- The authorize page blocks token issuance when allowed_embed_origins is NULL
-- (mandatory configuration — camp admins must set this before embed OAuth works).

ALTER TABLE camp_keys
  ADD COLUMN IF NOT EXISTS allowed_embed_origins text[] DEFAULT NULL;

-- Tighten the existing RLS policy to be explicit about the target role.
DROP POLICY IF EXISTS camp_keys_admin_read ON camp_keys;
CREATE POLICY camp_keys_admin_read ON camp_keys
  FOR SELECT
  TO authenticated
  USING (public.current_org_id() = org_id);
