-- PLA-1272: make phone_verifications server-only (no authenticated policies).
--
-- The pulled remote schema had a SELECT policy `org_id = current_org_id()`, which
-- let ANY authenticated member read EVERY member's row. That is worse than
-- cross-tenant exposure: `otp_code` is the (HMAC) code, and a 6-digit code is
-- brute-forceable in an instant if the member can read the row. So the table is
-- read/written only by the server domain via dbAdmin (ADR-013) and carries NO
-- authenticated policy at all — RLS enabled with zero policies is deny-all for
-- `authenticated`, which is correct for a shared secret.
--
-- `otp_code` stores an HMAC-SHA256 hash. This pulled table predates hashing; any
-- unverified plaintext code left on it is cleared so nothing legacy is verifiable.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

COMMENT ON COLUMN public.phone_verifications.otp_code IS
  'HMAC-SHA256 hash of the OTP (PLA-1272) — never the plaintext code; server-only, never exposed to a session.';

UPDATE public.phone_verifications
SET otp_code = NULL, otp_expires_at = NULL
WHERE otp_code IS NOT NULL;

DROP POLICY IF EXISTS phone_verifications_select_org ON public.phone_verifications;

