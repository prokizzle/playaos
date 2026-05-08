-- org_configs: Clerk-synced org metadata (PLA-327)
-- Stores plan_tier and feature_flags synced from Clerk publicMetadata.
-- org_id is the PK (one row per org), FK to organizations.
CREATE TABLE IF NOT EXISTS org_configs (
  org_id        uuid PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  plan_tier     text,
  feature_flags jsonb NOT NULL DEFAULT '{}',
  clerk_metadata_hash text,
  synced_at     timestamptz NOT NULL DEFAULT now()
);

