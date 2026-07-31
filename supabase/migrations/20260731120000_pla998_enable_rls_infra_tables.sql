-- PLA-998: enable RLS on the last two tables that lacked it.
--
-- A Supabase advisory flagged `circuit_breaker_state` and `interview_booking_tokens` as the
-- only two tables in the project with RLS disabled — "fully exposed to the anon and
-- authenticated roles used by Supabase client libraries". The anon key ships in client
-- bundles, so that means readable and writable by anyone who opens devtools.
--
-- `interview_booking_tokens` is the sharper of the two: the rows are bearer credentials for
-- booking an interview slot. Readable means enumerating them and acting as another
-- applicant; writable means minting your own. `circuit_breaker_state` is an integrity
-- problem instead — writable state lets someone force an email breaker open (denying
-- delivery) or hold it closed (defeating the protection), and both look like a flaky
-- integration rather than an attack.
--
-- DENY-ALL IS THE CORRECT POLICY SET HERE, and that is a conclusion from tracing callers,
-- not an assumption. Every entry point reaches these tables through `dbAdmin` (the service
-- role, which bypasses RLS):
--
--   circuit_breaker_state    portal-data/src/email/circuit-breaker.ts
--                            portal-data/src/email/circuit-breaker-persistence.ts
--                            — both import dbAdmin directly.
--
--   interview_booking_tokens portal-data/src/scheduling/{tokens,bookings}.ts take an
--                            injected client, and every call site passes dbAdmin:
--                            services/api/src/routes/embed/schedule.ts (3x resolveToken,
--                            bookSlot, cancelBooking, rescheduleBooking) and
--                            services/api/src/routes/embed/admin/booking-tokens.ts
--                            (createBookingToken, getBookingToken). The inner `tx`/`client`
--                            values are derived from those.
--
-- So enabling RLS with no policies changes nothing for the application and closes the hole
-- for browser roles. Same shape as `migration_sessions`, which the RLS audit already models
-- as a deny-all table.

SET lock_timeout = '2s';
SET statement_timeout = '20s';

ALTER TABLE public.circuit_breaker_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.interview_booking_tokens ENABLE ROW LEVEL SECURITY;

-- RLS alone is not enough. Supabase's default privileges grant ALL on tables to anon and
-- authenticated, and those grants survive independently of RLS — so without this, RLS would
-- be the single control standing between the anon key and these rows, and any future
-- permissive policy would silently become a write path. (Same gap found on the marketplace
-- tables in PLA-1000; the BM tables in ADR-063 already use this stricter form.)
REVOKE ALL ON public.circuit_breaker_state FROM anon, authenticated;
REVOKE ALL ON public.interview_booking_tokens FROM anon, authenticated;
