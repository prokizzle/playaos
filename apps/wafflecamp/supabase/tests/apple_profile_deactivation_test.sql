BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT no_plan();
INSERT INTO auth.users (id, email) VALUES
  ('92000000-0000-4000-8000-000000000001', 'apple-approved@example.test'),
  ('92000000-0000-4000-8000-000000000002', 'apple-pending@example.test');
INSERT INTO public.profiles (id, email, referral_code, status, role) VALUES
  ('92000000-0000-4000-8000-000000000001', 'apple-approved@example.test', 'apple-test-1', 'active', 'member'),
  ('92000000-0000-4000-8000-000000000002', 'apple-pending@example.test', 'apple-test-2', 'pending', 'applicant')
ON CONFLICT (id) DO UPDATE SET status=EXCLUDED.status, role=EXCLUDED.role;
INSERT INTO public.applications (user_id, year, status) VALUES
  ('92000000-0000-4000-8000-000000000001', EXTRACT(YEAR FROM NOW())::integer, 'approved'),
  ('92000000-0000-4000-8000-000000000002', EXTRACT(YEAR FROM NOW())::integer, 'pending');
SELECT lives_ok($$UPDATE public.profiles SET status='inactive' WHERE id='92000000-0000-4000-8000-000000000001'$$,
  'approved current-year applicant can be deactivated');
SELECT lives_ok($$UPDATE public.profiles SET status='inactive' WHERE id='92000000-0000-4000-8000-000000000002'$$,
  'pending current-year applicant can be deactivated');
SELECT is((SELECT status FROM public.profiles WHERE id='92000000-0000-4000-8000-000000000001'),
  'inactive', 'deactivation persisted');
SELECT is((SELECT status FROM public.applications WHERE user_id='92000000-0000-4000-8000-000000000001'),
  'approved', 'account deactivation preserves application decision');
SELECT throws_ok($$UPDATE public.profiles SET status='active' WHERE id='92000000-0000-4000-8000-000000000002'$$,
  'P0001', NULL, 'pending applicant still cannot become active');
SELECT throws_ok($$UPDATE public.profiles SET status='pending' WHERE id='92000000-0000-4000-8000-000000000001'$$,
  'P0001', NULL, 'approved application still enforces other status pairs');
SELECT lives_ok($$UPDATE public.profiles SET status='active' WHERE id='92000000-0000-4000-8000-000000000001'$$,
  'approved application retains valid active transition');
SELECT * FROM finish();
ROLLBACK;
