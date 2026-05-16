-- PLA-490 (Phase 1a, T7): rotating refresh tokens with chain-tracking.
--
-- Each rotation issues a new row referencing the parent via parent_id.
-- Reuse of an already-used token (used_at IS NOT NULL) is treated as theft:
-- the entire chain is invalidated and a security_event is recorded.
CREATE TABLE refresh_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  client_id text NOT NULL REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
  parent_id uuid REFERENCES refresh_tokens(id),
  used_at timestamptz,
  invalidated_at timestamptz,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX refresh_tokens_chain_idx ON refresh_tokens(parent_id)
  WHERE invalidated_at IS NULL;
CREATE INDEX refresh_tokens_profile_client_idx ON refresh_tokens(profile_id, client_id, expires_at);

COMMENT ON TABLE refresh_tokens IS 'Rotating refresh tokens. Reuse of a used token invalidates the chain (theft detection).';
COMMENT ON COLUMN refresh_tokens.parent_id IS 'Self-reference forming a rotation chain; chain root has parent_id NULL.';
