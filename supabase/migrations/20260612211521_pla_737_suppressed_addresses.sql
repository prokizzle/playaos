-- PLA-737 (PLA-722 Slice 6): Suppression list for permanently failed addresses.
-- Every hard bounce (5xx SMTP) and spam complaint must immediately suppress
-- the recipient address to protect sender reputation. Without this, the
-- retry system burns through quota on known-bad addresses.

CREATE TABLE IF NOT EXISTS suppressed_addresses (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  address         TEXT NOT NULL,
  reason          TEXT NOT NULL DEFAULT 'hard_bounce',
  suppressed_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  source_email_id UUID REFERENCES email_logs(id) ON DELETE SET NULL,
  org_id          UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  UNIQUE (address, org_id)
);

CREATE INDEX IF NOT EXISTS idx_suppressed_addresses_address
  ON suppressed_addresses USING btree (address);

CREATE INDEX IF NOT EXISTS idx_suppressed_addresses_org
  ON suppressed_addresses USING btree (org_id);

ALTER TABLE suppressed_addresses ENABLE ROW LEVEL SECURITY;

CREATE POLICY suppressed_addresses_read_org ON suppressed_addresses
  FOR SELECT
  TO authenticated
  USING (org_id = public.current_org_id());
