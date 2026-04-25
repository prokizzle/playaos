-- API keys table for @playaos/mcp and the public REST API.
-- Keys are hashed (SHA-256) before storage; raw keys are never persisted.
-- Each key is scoped to one org with a per-key permission scope list.
CREATE TABLE api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  key_hash text NOT NULL UNIQUE,
  name text NOT NULL,
  scopes text[] NOT NULL DEFAULT '{}',
  last_used_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by_user_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  revoked_at timestamptz
);

CREATE INDEX api_keys_org_id_idx ON api_keys(org_id);
CREATE INDEX api_keys_key_hash_idx ON api_keys(key_hash) WHERE revoked_at IS NULL;

-- RLS
ALTER TABLE api_keys ENABLE ROW LEVEL SECURITY;

-- Super admins can read their org's API keys (UI only ever shows non-revoked)
CREATE POLICY "api_keys_select" ON api_keys
  FOR SELECT TO authenticated
  USING (
    org_id = (((auth.jwt() -> 'publicMetadata'::text) ->> 'orgId'::text))::uuid
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.clerk_user_id = (auth.jwt() ->> 'sub'::text)
        AND p.org_id = api_keys.org_id
        AND p.role = 'super_admin'
    )
  );

-- Only super_admins can create keys
CREATE POLICY "api_keys_insert" ON api_keys
  FOR INSERT TO authenticated
  WITH CHECK (
    org_id = (((auth.jwt() -> 'publicMetadata'::text) ->> 'orgId'::text))::uuid
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.clerk_user_id = (auth.jwt() ->> 'sub'::text)
        AND p.org_id = api_keys.org_id
        AND p.role = 'super_admin'
    )
  );

-- Only super_admins can revoke (UPDATE) keys.
-- WITH CHECK enforces that org_id cannot be changed during update — pre-update
-- (USING) and post-update (WITH CHECK) both must match the caller's org.
CREATE POLICY "api_keys_update" ON api_keys
  FOR UPDATE TO authenticated
  USING (
    org_id = (((auth.jwt() -> 'publicMetadata'::text) ->> 'orgId'::text))::uuid
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.clerk_user_id = (auth.jwt() ->> 'sub'::text)
        AND p.org_id = api_keys.org_id
        AND p.role = 'super_admin'
    )
  )
  WITH CHECK (
    org_id = (((auth.jwt() -> 'publicMetadata'::text) ->> 'orgId'::text))::uuid
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.clerk_user_id = (auth.jwt() ->> 'sub'::text)
        AND p.org_id = api_keys.org_id
        AND p.role = 'super_admin'
    )
  );
