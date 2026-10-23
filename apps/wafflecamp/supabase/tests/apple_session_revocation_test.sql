BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT no_plan();

INSERT INTO auth.users (id, banned_until) VALUES
  ('90000000-0000-4000-8000-000000000001', now() + interval '1 day'),
  ('90000000-0000-4000-8000-000000000002', NULL);
INSERT INTO auth.sessions (id, user_id) VALUES
  ('91000000-0000-4000-8000-000000000001', '90000000-0000-4000-8000-000000000001'),
  ('91000000-0000-4000-8000-000000000002', '90000000-0000-4000-8000-000000000002');
INSERT INTO auth.refresh_tokens (token, user_id, session_id) VALUES
  ('apple-revocation-test-1', '90000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000001'),
  ('apple-revocation-test-2', '90000000-0000-4000-8000-000000000002', '91000000-0000-4000-8000-000000000002');

SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT public.revoke_apple_user_sessions('90000000-0000-4000-8000-000000000001')$$,
  '42501', NULL, 'anonymous cannot revoke sessions');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT throws_ok($$SELECT public.revoke_apple_user_sessions('90000000-0000-4000-8000-000000000001')$$,
  '42501', NULL, 'member cannot revoke sessions');
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT throws_ok($$SELECT public.revoke_apple_user_sessions('90000000-0000-4000-8000-000000000002')$$,
  '22023', 'Apple session revocation requires a banned user', 'refuses unbanned user');
SELECT throws_ok($$SELECT public.revoke_apple_user_sessions(NULL)$$,
  '22023', 'Apple session revocation requires a banned user', 'refuses null user');
SELECT throws_ok($$SELECT public.revoke_apple_user_sessions('90000000-0000-4000-8000-000000000003')$$,
  '22023', 'Apple session revocation requires a banned user', 'refuses unknown user');
SELECT lives_ok($$SELECT public.revoke_apple_user_sessions('90000000-0000-4000-8000-000000000001')$$,
  'service role revokes banned user');
SELECT lives_ok($$SELECT public.revoke_apple_user_sessions('90000000-0000-4000-8000-000000000001')$$,
  'repeated notification is safe');
RESET ROLE;
SELECT is((SELECT count(*)::integer FROM auth.sessions WHERE user_id='90000000-0000-4000-8000-000000000001'),
  0, 'banned user sessions removed');
SELECT is((SELECT count(*)::integer FROM auth.refresh_tokens WHERE user_id='90000000-0000-4000-8000-000000000001'),
  0, 'banned user refresh tokens cascaded');
SELECT is((SELECT count(*)::integer FROM auth.sessions WHERE user_id='90000000-0000-4000-8000-000000000002'),
  1, 'other user session preserved');
SELECT is((SELECT count(*)::integer FROM auth.refresh_tokens WHERE user_id='90000000-0000-4000-8000-000000000002'),
  1, 'other user refresh token preserved');
SELECT * FROM finish();
ROLLBACK;
