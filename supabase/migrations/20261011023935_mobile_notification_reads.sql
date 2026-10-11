-- ADR-107: API-only per-recipient inbox receipts, alongside the portal high-water mark.
set lock_timeout = '2s';
set statement_timeout = '20s';

CREATE TABLE public.notification_reads (
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  notification_id uuid NOT NULL REFERENCES public.notification_log(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, profile_id, notification_id)
);
CREATE INDEX notification_reads_profile_id_idx ON public.notification_reads (profile_id);
CREATE INDEX notification_reads_notification_id_idx ON public.notification_reads (notification_id);
ALTER TABLE public.notification_reads ENABLE ROW LEVEL SECURITY;
-- No browser use: verified server API only. No permissive policies or realtime publication.
REVOKE ALL ON public.notification_reads FROM anon, authenticated, rls_client;
GRANT ALL ON public.notification_reads TO service_role;
COMMENT ON TABLE public.notification_reads IS
  'ADR-107: server-only member inbox read receipts; all API operations validate tenant and recipient.';
