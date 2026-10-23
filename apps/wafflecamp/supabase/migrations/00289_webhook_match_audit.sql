-- Audit trail for admin-driven webhook reassignment.
-- Each row records: who reassigned which webhook to which profile, and the
-- before/after email so we can reconstruct what was paid to whom.

CREATE TABLE public.webhook_match_audit (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  webhook_id            UUID NOT NULL REFERENCES public.webhook_logs(id) ON DELETE CASCADE,
  matched_by_user_id    UUID NOT NULL REFERENCES public.profiles(id),
  matched_to_profile_id UUID NOT NULL REFERENCES public.profiles(id),
  original_email        TEXT,
  new_email             TEXT NOT NULL,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_webhook_match_audit_webhook_id ON public.webhook_match_audit (webhook_id);
CREATE INDEX idx_webhook_match_audit_matched_by ON public.webhook_match_audit (matched_by_user_id);

ALTER TABLE public.webhook_match_audit ENABLE ROW LEVEL SECURITY;

-- Admins read-only; writes happen through the service client in server actions.
CREATE POLICY "Admins can read webhook match audit"
  ON public.webhook_match_audit FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid()
        AND role IN ('admin', 'super_admin')
    )
  );
