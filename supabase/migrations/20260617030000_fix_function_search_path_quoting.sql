-- Fix malformed search_path on functions hardened in PLA-528.
--
-- 20260519194718_pla_528_security_hardening.sql and
-- 20260524052000_supabase_auth_hook_claims.sql ran:
--     ALTER FUNCTION ... SET search_path = 'public, pg_temp';
-- The single-quoted value is parsed as ONE schema literally named
-- "public, pg_temp" (comma included), not the two schemas public + pg_temp.
-- Any unqualified object reference inside those functions then fails to
-- resolve. find_potential_member_duplicates references `profiles` and
-- `levenshtein` unqualified, so /admin/accounts 500s with
-- `relation "profiles" does not exist` (Sentry PLAYA-OS-PORTAL-6).
--
-- The other functions survived only because they fully-qualify their
-- references (public.profiles, auth.jwt(), ...), but their search_path is
-- still pinned to a bogus schema — defeating the hardening. Reset all of them
-- to the correct unquoted, comma-separated list.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

ALTER FUNCTION public.current_clerk_user_id() SET search_path = public, pg_temp;
ALTER FUNCTION public.current_org_id() SET search_path = public, pg_temp;
ALTER FUNCTION public.current_profile_id() SET search_path = public, pg_temp;
ALTER FUNCTION public.current_supabase_user_id() SET search_path = public, pg_temp;
ALTER FUNCTION public.custom_access_token_hook(jsonb) SET search_path = public, pg_temp;
ALTER FUNCTION public.find_potential_member_duplicates(uuid) SET search_path = public, pg_temp;
ALTER FUNCTION public.immutable_unaccent(text) SET search_path = public, pg_temp;
ALTER FUNCTION public.page_blocks_set_updated_at() SET search_path = public, pg_temp;
