-- migrations/010-org-integrations.sql
CREATE TABLE IF NOT EXISTS org_integrations (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      UUID REFERENCES organizations(id) ON DELETE CASCADE,
  scope       TEXT NOT NULL DEFAULT 'org',
  provider    TEXT NOT NULL,
  credentials JSONB NOT NULL DEFAULT '{}',
  metadata    JSONB NOT NULL DEFAULT '{}',
  is_active   BOOLEAN NOT NULL DEFAULT false,
  verified_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One config per provider per org (platform rows have org_id = NULL)
CREATE UNIQUE INDEX IF NOT EXISTS org_integrations_org_provider_key
  ON org_integrations (COALESCE(org_id, '00000000-0000-0000-0000-000000000000'), provider);

-- Fast lookup by org
CREATE INDEX IF NOT EXISTS idx_org_integrations_org_id ON org_integrations(org_id);
