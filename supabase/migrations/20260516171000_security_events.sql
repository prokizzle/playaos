-- PLA-490 (Phase 1a, T8): security audit log for auth-app trust-boundary events.
--
-- Append-only; consumed by ops dashboards and (later) rate-limit/lockout logic.
-- profile_id and client_id are nullable so we can log pre-auth events.
CREATE TABLE security_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  profile_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  client_id text REFERENCES oauth_clients(client_id) ON DELETE SET NULL,
  event_type text NOT NULL,
  metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX security_events_org_id_idx ON security_events(org_id, created_at DESC);

COMMENT ON TABLE security_events IS 'Append-only audit log for auth-app trust-boundary events (refresh reuse, invalid client, rate limit hits, etc).';
COMMENT ON COLUMN security_events.event_type IS 'Short identifier (e.g., refresh_reuse_detected, exchange_invalid_pkce, rate_limit_exceeded).';
