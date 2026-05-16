-- PLA-490 (Phase 1a, T5): OAuth clients registered per-org.
--
-- `type = 'public'` — browser apps; PKCE-only, no client_secret_hash.
-- `type = 'confidential'` — server-to-server; client_secret_hash required.
-- `requires_short_session` — when true, exchange returns a 5-minute token
-- with no refresh_token (rather than the default 15-minute id + 30-day refresh).
CREATE TABLE oauth_clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  client_id text NOT NULL UNIQUE,
  client_secret_hash text,
  type text NOT NULL CHECK (type IN ('public', 'confidential')),
  redirect_uris text[] NOT NULL,
  name text NOT NULL,
  requires_short_session boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz,
  CHECK (
    (type = 'public' AND client_secret_hash IS NULL) OR
    (type = 'confidential' AND client_secret_hash IS NOT NULL)
  )
);

CREATE INDEX oauth_clients_org_id_idx ON oauth_clients(org_id);
CREATE INDEX oauth_clients_client_id_idx ON oauth_clients(client_id) WHERE revoked_at IS NULL;

COMMENT ON TABLE oauth_clients IS 'OAuth clients registered per-camp; consumed by auth.playaos.app exchange/refresh endpoints.';
COMMENT ON COLUMN oauth_clients.type IS 'public = browser/SPA (PKCE only); confidential = server (client_secret required).';
COMMENT ON COLUMN oauth_clients.requires_short_session IS 'When true, exchange issues a 5-minute access token with no refresh_token.';
