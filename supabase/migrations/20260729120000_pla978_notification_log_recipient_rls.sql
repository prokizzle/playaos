-- PLA-978: scope notification_log reads to the actual recipient.
--
-- The previous policy was `org_id = current_org_id()`, which had two problems:
--
--  1. It ignored `user_ids` entirely — the column recording who a notification is FOR
--     was audit metadata that nothing enforced. Any org member could read every
--     notification in the camp, including admin messages aimed at one person.
--
--  2. It did not actually work for the browser. `current_org_id()` reads the `org_id`
--     JWT claim, and the custom access-token hook returns early unless the token carries
--     a `client_id` — i.e. it enriches OAuth/MCP tokens only, never an ordinary portal
--     session. For a browser session the claim is absent, so the policy matched NOTHING.
--     Combined with the empty `supabase_realtime` publication (PLA-977), in-app
--     notifications were dead twice over.
--
-- The new policy keys on `sub`, the only claim reliably present in every Supabase
-- session, and derives both the org and the profile from `profiles` — so it holds for
-- browser sessions and OAuth tokens alike, and enforces recipient membership.
--
-- Server-side by design: a client-side filter would still ship every row to the browser.
set lock_timeout = '2s';
set statement_timeout = '20s';

-- RLS on this table was enabled OUT OF BAND: it is on in production, but neither the
-- enablement nor the old policy appears in any migration (the baseline dump predates
-- both). A database rebuilt from migrations alone would therefore create the policy
-- below and leave it INERT, with the table fully readable. Enable explicitly so this
-- migration is self-sufficient; it is a no-op where RLS is already on.
ALTER TABLE public.notification_log ENABLE ROW LEVEL SECURITY;

-- Drops the only policy that exists on this table in production (verified:
-- pg_policies returns exactly one row, notification_log_select_org). IF EXISTS covers
-- the fresh-database case where it was never created.
DROP POLICY IF EXISTS notification_log_select_org ON public.notification_log;

-- Resolving the caller's profiles CANNOT be a plain subquery against `profiles`: RLS
-- applies inside a policy's subqueries, and `profiles_select` is itself
-- `org_id = current_org_id()` — NULL for browser sessions. The subquery would return zero
-- rows and this policy would be another deny-all, which is the exact failure it exists to
-- fix.
--
-- SECURITY DEFINER so the lookup runs unfiltered. It is safe because it derives entirely
-- from `sub` on the caller's own token: there is no argument to manipulate and it can only
-- ever return the caller's own profile ids. A profile id already implies its org, so no
-- separate org predicate is needed.
CREATE OR REPLACE FUNCTION public.current_profile_ids_in_org(p_org_id uuid)
  RETURNS uuid[]
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT coalesce(array_agg(p.id), '{}'::uuid[])
  FROM public.profiles p
  WHERE p.supabase_user_id = public.current_supabase_user_id()
    AND p.org_id = p_org_id
$$;

REVOKE ALL ON FUNCTION public.current_profile_ids_in_org(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_profile_ids_in_org(uuid) TO authenticated;

COMMENT ON FUNCTION public.current_profile_ids_in_org(uuid) IS
  'Profile ids the calling Supabase user owns WITHIN the given org. SECURITY DEFINER so RLS on profiles cannot filter it; derives solely from the caller''s own sub claim (PLA-978, ADR-061).';

-- Org-scoped as well as recipient-scoped. Passing the row's own org_id means the matched
-- profile must belong to the SAME org as the notification — so a malformed user_ids entry
-- naming a profile from another camp cannot leak the row, which a bare recipient check
-- would have allowed.
--
-- Note what this deliberately does NOT do: it cannot restrict delivery to "the camp the
-- browser is currently viewing". Session tokens carry no org claim — tenancy comes from
-- the request host (ADR-024) — so a multi-camp user legitimately matches their own
-- notifications in every camp they belong to. Scoping delivery to the current camp is the
-- subscription's job, and the listener passes an org filter for exactly that reason.
--
-- `&&` (array overlap) is GIN-indexable.
CREATE POLICY notification_log_select_recipient ON public.notification_log
  FOR SELECT
  TO authenticated
  USING (user_ids && public.current_profile_ids_in_org(org_id));

-- Supports the per-recipient lookup above; the existing indexes are on org and status.
-- Non-concurrent is deliberate and matches 20260627151621_marketplace_listings_schema:
-- these migrations run in a transaction (assume_in_transaction), where CONCURRENTLY is
-- not permitted, and notification_log is small enough that the brief write lock is a
-- non-event. Reads continue throughout.
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX IF NOT EXISTS idx_notification_log_user_ids
  ON public.notification_log USING gin (user_ids);

COMMENT ON COLUMN public.notification_log.user_ids IS
  'Intended recipients. ENFORCED by notification_log_select_recipient RLS (PLA-978) — not audit metadata.';
