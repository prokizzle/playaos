-- PLA-393: camp_keys table for the PlayaOS Embed SDK.
-- Camp keys are non-secret, per-org identifiers safe in public HTML.
-- Pattern mirrors Stripe's publishable key model (pk_live_ prefix).

CREATE TABLE camp_keys (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  key        TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL DEFAULT 'Default',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  CONSTRAINT camp_keys_key_format CHECK (key ~ '^pk_live_[A-Za-z0-9]{32}$')
);

CREATE INDEX idx_camp_keys_org ON camp_keys USING btree (org_id);
CREATE INDEX idx_camp_keys_key ON camp_keys USING btree (key) WHERE revoked_at IS NULL;

-- RLS: admins can read their own org's keys. Public endpoint bypasses RLS
-- via dbAdmin (reads key → org mapping without auth).
ALTER TABLE camp_keys ENABLE ROW LEVEL SECURITY;

CREATE POLICY camp_keys_admin_read ON camp_keys
  FOR SELECT
  TO authenticated
  USING (public.current_org_id() = org_id);

-- Auto-provision a default camp key for existing orgs that don't have one.
-- gen_random_bytes(32) → 64 hex chars; truncate to 32 to satisfy the CHECK constraint.
INSERT INTO camp_keys (org_id, key, name)
SELECT id, 'pk_live_' || substring(encode(gen_random_bytes(32), 'hex'), 1, 32), 'Default'
FROM organizations
WHERE NOT EXISTS (
  SELECT 1 FROM camp_keys WHERE camp_keys.org_id = organizations.id
);
