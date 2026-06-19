-- PLA-748: Member referral tracking.
-- Members refer prospective members by email; admins track each referral's
-- lifecycle (pending → joined/declined). Org-scoped like every tenant table.

CREATE TABLE referrals (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_id    uuid NOT NULL,
  referred_email text NOT NULL,
  referred_name  text,
  status         text NOT NULL DEFAULT 'pending'
                   CHECK (status = ANY (ARRAY['pending'::text, 'joined'::text, 'declined'::text])),
  created_at     timestamptz NOT NULL DEFAULT now(),
  org_id         uuid NOT NULL,
  CONSTRAINT referrals_referrer_id_fkey FOREIGN KEY (referrer_id) REFERENCES profiles(id) ON DELETE CASCADE,
  CONSTRAINT referrals_org_id_organizations_id_fk FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE
);

-- Composite index covering the list query (WHERE org_id ORDER BY created_at DESC);
-- a standalone org_id index would be redundant given this leading-column prefix.
CREATE INDEX idx_referrals_org_created_at ON referrals USING btree (org_id, created_at DESC);
CREATE INDEX idx_referrals_referrer ON referrals USING btree (referrer_id);

ALTER TABLE referrals ENABLE ROW LEVEL SECURITY;

-- SELECT-only policy, matching member_tags / suppressed_addresses. Writes go
-- through the privileged (RLS-bypassing) `db`/`dbAdmin` client in services/api,
-- so no INSERT/UPDATE policy is needed here (see ADR-013).
CREATE POLICY referrals_select_org ON referrals
  FOR SELECT
  TO authenticated
  USING (org_id = public.current_org_id());
