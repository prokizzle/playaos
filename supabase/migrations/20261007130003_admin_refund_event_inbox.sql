-- Verified provider refunds retain their source identity even when their opaque
-- transaction reference cannot be matched to our payment ledger automatically.
SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE TABLE IF NOT EXISTS public.refund_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  givebutter_refund_id text NOT NULL,
  givebutter_transaction_id text NOT NULL,
  amount numeric(10,2) NOT NULL,
  method text,
  reason text,
  status text NOT NULL DEFAULT 'succeeded',
  refunded_at timestamptz NOT NULL,
  payment_id uuid,
  linked_by uuid,
  linked_at timestamptz,
  raw_payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT refund_events_org_provider_id_key UNIQUE (org_id, givebutter_refund_id),
  CONSTRAINT refund_events_amount_check CHECK (amount >= 0),
  CONSTRAINT refund_events_org_id_fkey FOREIGN KEY (org_id)
    REFERENCES public.organizations(id) ON DELETE CASCADE,
  -- A deleted payment returns its refund to the unmatched inbox; the verified
  -- provider evidence is never lost with the ledger row.
  CONSTRAINT refund_events_payment_id_fkey FOREIGN KEY (payment_id)
    REFERENCES public.payments(id) ON DELETE SET NULL,
  -- Removing the admin who linked a refund must not block their profile delete.
  CONSTRAINT refund_events_linked_by_fkey FOREIGN KEY (linked_by)
    REFERENCES public.profiles(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS refund_events_unmatched_idx
  ON public.refund_events(org_id, refunded_at) WHERE payment_id IS NULL;
-- Backs the payment_id FK so a payment delete does not scan refund_events.
CREATE INDEX IF NOT EXISTS refund_events_payment_id_idx
  ON public.refund_events(payment_id) WHERE payment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS refund_events_linked_by_idx
  ON public.refund_events(linked_by) WHERE linked_by IS NOT NULL;
ALTER TABLE public.refund_events ENABLE ROW LEVEL SECURITY;
-- Finance mutations use the scoped server API; browser roles cannot read money records directly.
REVOKE ALL ON public.refund_events FROM anon, authenticated;
GRANT ALL ON public.refund_events TO service_role;
