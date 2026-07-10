-- Harden PLA-209 migration sessions: source Supabase service-role keys are
-- encrypted at rest here, but browser roles should never be able to read even
-- the ciphertext through PostgREST.

set lock_timeout = '10s';
set statement_timeout = '30s';

REVOKE ALL ON TABLE public.migration_sessions FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.migration_sessions TO postgres, service_role;
ALTER TABLE public.migration_sessions ENABLE ROW LEVEL SECURITY;
