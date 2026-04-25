-- Org-wide configuration singleton.
-- One row per org, enforced by unique constraint on org_id.
CREATE TABLE app_config (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  camp_google_calendar_id text,
  camp_google_calendar_name text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT app_config_org_id_unique UNIQUE (org_id)
);

-- RLS
ALTER TABLE app_config ENABLE ROW LEVEL SECURITY;

-- Authenticated users can read their own org's config
CREATE POLICY "app_config_select" ON app_config
  FOR SELECT TO authenticated
  USING (
    org_id = (((auth.jwt() -> 'publicMetadata'::text) ->> 'orgId'::text))::uuid
  );

-- Only super_admins can update their org's config
CREATE POLICY "app_config_update" ON app_config
  FOR UPDATE TO authenticated
  USING (
    org_id = (((auth.jwt() -> 'publicMetadata'::text) ->> 'orgId'::text))::uuid
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.clerk_user_id = (auth.jwt() ->> 'sub'::text)
        AND p.org_id = app_config.org_id
        AND p.role = 'super_admin'
    )
  );

-- Only super_admins can insert config (for initial setup)
CREATE POLICY "app_config_insert" ON app_config
  FOR INSERT TO authenticated
  WITH CHECK (
    org_id = (((auth.jwt() -> 'publicMetadata'::text) ->> 'orgId'::text))::uuid
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.clerk_user_id = (auth.jwt() ->> 'sub'::text)
        AND p.org_id = app_config.org_id
        AND p.role = 'super_admin'
    )
  );
