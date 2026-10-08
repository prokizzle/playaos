-- Preserve existing opaque interview calendar subscriptions during the Waffles cutover.
--
-- The token is a bearer credential: anyone holding it reads the interviewer's
-- candidate bookings. It must not live on `profiles`, where `authenticated` has
-- table-level SELECT and `profiles_select` is org-wide, so any camp member could read
-- (and, through the self-update policy, set) every admin's token. It lives in its own
-- table with RLS enabled and no policies (deny-all for browser roles); only the server
-- domain reads or rotates it through dbAdmin (ADR-013), like interview_booking_tokens.
--
-- Distinct from the per-camp important-dates feed token (camp_settings key
-- `calendar_feed_token`, `cal_<hex>`), which subscribes to public camp dates.
SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE TABLE IF NOT EXISTS public.profile_calendar_feed_tokens (
  profile_id uuid PRIMARY KEY,
  org_id uuid NOT NULL,
  token uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT profile_calendar_feed_tokens_profile_id_fkey FOREIGN KEY (profile_id)
    REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT profile_calendar_feed_tokens_org_id_fkey FOREIGN KEY (org_id)
    REFERENCES public.organizations(id) ON DELETE CASCADE
);
-- One subscription resolves to exactly one interviewer.
CREATE UNIQUE INDEX IF NOT EXISTS profile_calendar_feed_tokens_token_key
  ON public.profile_calendar_feed_tokens(token);
CREATE INDEX IF NOT EXISTS profile_calendar_feed_tokens_org_id_idx
  ON public.profile_calendar_feed_tokens(org_id);

ALTER TABLE public.profile_calendar_feed_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.profile_calendar_feed_tokens FROM anon, authenticated;
GRANT ALL ON public.profile_calendar_feed_tokens TO service_role;
COMMENT ON TABLE public.profile_calendar_feed_tokens IS
  'Server-only bearer tokens for per-interviewer calendar feeds. No browser role may read or write them.';
-- Roll back in a new migration only after disabling migrated subscriptions.
