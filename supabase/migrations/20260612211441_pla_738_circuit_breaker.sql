-- PLA-738 (PLA-722 Slice 7): Per-domain circuit breaker.
-- Prevents retry storms when a destination domain (e.g. gmail.com) is
-- deferring all email. Tracks per-domain failure rates and opens circuits
-- to skip retries until the domain recovers.

CREATE TABLE IF NOT EXISTS circuit_breaker_state (
  domain           TEXT PRIMARY KEY,
  state            TEXT NOT NULL DEFAULT 'closed',
  failure_count    INTEGER NOT NULL DEFAULT 0,
  success_count    INTEGER NOT NULL DEFAULT 0,
  last_failure_at  TIMESTAMPTZ,
  opened_at        TIMESTAMPTZ,
  half_open_at     TIMESTAMPTZ,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT circuit_breaker_state_check CHECK (state IN ('closed', 'open', 'half_open'))
);

-- Auto-maintain updated_at via moddatetime extension (PLA-337)
DROP TRIGGER IF EXISTS handle_updated_at ON circuit_breaker_state;
CREATE TRIGGER handle_updated_at
  BEFORE UPDATE ON circuit_breaker_state
  FOR EACH ROW EXECUTE FUNCTION moddatetime(updated_at);

-- No RLS — this is a global table queried by the cron endpoint (bypasses RLS via dbAdmin).
