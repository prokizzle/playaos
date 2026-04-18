-- migrations/022-crowded-schema.sql
-- Crowded financial integration: new columns on organizations/profiles/payments + dues_collections table

-- Crowded columns on organizations
ALTER TABLE organizations
  ADD COLUMN IF NOT EXISTS crowded_org_id text,
  ADD COLUMN IF NOT EXISTS crowded_chapter_id text,
  ADD COLUMN IF NOT EXISTS financial_provider text,
  ADD COLUMN IF NOT EXISTS crowded_status text;

ALTER TABLE organizations
  ADD CONSTRAINT organizations_financial_provider_check
    CHECK (financial_provider IN ('crowded', 'givebutter', 'zeffy') OR financial_provider IS NULL),
  ADD CONSTRAINT organizations_crowded_status_check
    CHECK (crowded_status IN ('pending_application', 'active', 'rejected') OR crowded_status IS NULL);

-- Crowded columns on profiles
ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS crowded_contact_id text,
  ADD COLUMN IF NOT EXISTS crowded_sync_pending boolean DEFAULT false;

-- Crowded columns on payments
ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS crowded_intent_id text UNIQUE,
  ADD COLUMN IF NOT EXISTS crowded_payment_id text,
  ADD COLUMN IF NOT EXISTS dues_collection_id uuid,
  ADD COLUMN IF NOT EXISTS payment_url text;

CREATE INDEX IF NOT EXISTS idx_payments_crowded_intent
  ON payments(crowded_intent_id)
  WHERE crowded_intent_id IS NOT NULL;

-- New dues_collections table
CREATE TABLE IF NOT EXISTS dues_collections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id),
  title text NOT NULL,
  camp_year integer NOT NULL,
  crowded_collection_id text UNIQUE,
  status text NOT NULL DEFAULT 'draft',
  created_at timestamptz DEFAULT now(),
  CONSTRAINT dues_collections_status_check
    CHECK (status IN ('draft', 'active', 'closed'))
);

CREATE INDEX IF NOT EXISTS idx_dues_collections_org
  ON dues_collections(org_id);

ALTER TABLE payments
  ADD CONSTRAINT payments_dues_collection_id_fkey
    FOREIGN KEY (dues_collection_id) REFERENCES dues_collections(id);
