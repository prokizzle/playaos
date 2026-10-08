-- Service-only receipts survive the application transaction so an accepted
-- invitation is never blindly resent after a later database failure.
SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE TABLE IF NOT EXISTS public.application_workflow_deliveries (
  operation_key text PRIMARY KEY,
  org_id uuid NOT NULL,
  application_id uuid NOT NULL,
  status text NOT NULL,
  provider_message_id text,
  interviewer_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT application_workflow_deliveries_org_id_fkey FOREIGN KEY (org_id)
    REFERENCES public.organizations(id) ON DELETE CASCADE,
  CONSTRAINT application_workflow_deliveries_status_check CHECK (status IN ('pending', 'accepted', 'uncertain'))
);
-- No application FK: receipt commits while the application row is locked by
-- another transaction; a FK lock would deadlock that send-first workflow.
ALTER TABLE public.application_workflow_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.application_workflow_deliveries FROM anon, authenticated;
GRANT ALL ON public.application_workflow_deliveries TO service_role;
CREATE INDEX IF NOT EXISTS application_workflow_deliveries_org_id_idx ON public.application_workflow_deliveries(org_id);
