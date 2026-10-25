-- Opt-in receipts are not application answers and must never inherit browser table grants.
SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE TABLE public.public_application_submission_receipts (
  org_id uuid NOT NULL REFERENCES public.organizations (id),
  submission_key uuid NOT NULL,
  application_id uuid NOT NULL REFERENCES public.applications (id) ON DELETE CASCADE,
  accepted_year integer NOT NULL,
  payload_hash text NOT NULL,
  PRIMARY KEY (org_id, submission_key),
  CONSTRAINT public_application_submission_receipts_application_id_key UNIQUE (application_id)
);

ALTER TABLE public.public_application_submission_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.public_application_submission_receipts FROM PUBLIC, anon, authenticated, rls_client;
GRANT ALL ON TABLE public.public_application_submission_receipts TO service_role;
