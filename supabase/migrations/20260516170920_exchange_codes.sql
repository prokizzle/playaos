-- PLA-490 (Phase 1a, T6): PKCE-bound authorization codes.
--
-- Single-use; redemption flips `redeemed_at` and the row is no longer matched
-- by the active partial index. Codes expire after 60 seconds; longer-lived
-- short tokens come from /api/auth/v1/exchange.
CREATE TABLE exchange_codes (
  code text PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  client_id text NOT NULL REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
  code_challenge text NOT NULL,
  return_to text NOT NULL,
  expires_at timestamptz NOT NULL,
  redeemed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX exchange_codes_active_idx ON exchange_codes(code, expires_at)
  WHERE redeemed_at IS NULL;

COMMENT ON TABLE exchange_codes IS 'PKCE-bound, single-use authorization codes redeemed at /api/auth/v1/exchange.';
COMMENT ON COLUMN exchange_codes.code_challenge IS 'S256 challenge; verifier is supplied at exchange time.';
