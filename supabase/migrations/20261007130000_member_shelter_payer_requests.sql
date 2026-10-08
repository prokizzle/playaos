-- Pre-shelter requests stay separate from assignments, whose shelter_id remains
-- non-null. All reads/writes use the authenticated API and dbAdmin (ADR-013);
-- do not restore Waffles' permissive payer UPDATE policy (PLA-1056).
SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE TABLE IF NOT EXISTS public.shelter_payer_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  requester_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  payer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  year integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT shelter_payer_requests_distinct_members CHECK (requester_id <> payer_id),
  CONSTRAINT shelter_payer_requests_members_year_key UNIQUE (org_id, requester_id, payer_id, year),
  CONSTRAINT shelter_payer_requests_camp_year_fk FOREIGN KEY (year, org_id)
    REFERENCES public.camp_years(year, org_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_shelter_payer_requests_payer ON public.shelter_payer_requests (org_id, payer_id, year);
ALTER TABLE public.shelter_payer_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shelter_payer_requests FROM anon, authenticated;
GRANT ALL ON public.shelter_payer_requests TO service_role;
COMMENT ON TABLE public.shelter_payer_requests IS
  'Server-only camp-year requests awaiting an intended payer to create a shelter. API scopes reads and resolution to that payer.';
