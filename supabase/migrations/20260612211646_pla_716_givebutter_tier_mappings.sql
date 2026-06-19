-- PLA-716: Givebutter tier mappings for dues tier ↔ Givebutter campaign ID linkage.
-- Enables auto-sync between PlayaOS fee tiers and Givebutter fundraising campaigns.

CREATE TABLE IF NOT EXISTS givebutter_tier_mappings (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  fee_tier_id     UUID NOT NULL REFERENCES fee_tiers(id) ON DELETE CASCADE,
  campaign_id     TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (org_id, fee_tier_id)
);

CREATE INDEX IF NOT EXISTS idx_givebutter_tier_mappings_org
  ON givebutter_tier_mappings USING btree (org_id);

ALTER TABLE givebutter_tier_mappings ENABLE ROW LEVEL SECURITY;

CREATE POLICY givebutter_tier_mappings_read_org ON givebutter_tier_mappings
  FOR SELECT
  TO authenticated
  USING (org_id = public.current_org_id());

-- Auto-maintain updated_at
DROP TRIGGER IF EXISTS handle_updated_at ON givebutter_tier_mappings;
CREATE TRIGGER handle_updated_at
  BEFORE UPDATE ON givebutter_tier_mappings
  FOR EACH ROW EXECUTE FUNCTION moddatetime(updated_at);
