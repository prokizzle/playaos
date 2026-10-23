BEGIN;
SELECT plan(5);

INSERT INTO auth.users (
  id,
  instance_id,
  email,
  encrypted_password,
  email_confirmed_at,
  confirmation_token,
  recovery_token,
  email_change_token_new,
  email_change,
  raw_app_meta_data,
  raw_user_meta_data,
  is_super_admin,
  created_at,
  updated_at,
  aud,
  role
) VALUES
  (
    '10000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'contract-section-member@example.test',
    crypt('TestPassword123!', gen_salt('bf')),
    now(),
    '',
    '',
    '',
    '',
    '{"provider": "email", "providers": ["email"]}',
    '{"name": "Contract Section Member"}',
    false,
    now(),
    now(),
    'authenticated',
    'authenticated'
  ),
  (
    '10000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'contract-section-admin@example.test',
    crypt('TestPassword123!', gen_salt('bf')),
    now(),
    '',
    '',
    '',
    '',
    '{"provider": "email", "providers": ["email"]}',
    '{"name": "Contract Section Admin"}',
    false,
    now(),
    now(),
    'authenticated',
    'authenticated'
  )
ON CONFLICT (id) DO NOTHING;

UPDATE public.profiles
SET role = 'member', status = 'active'
WHERE id = '10000000-0000-0000-0000-000000000001';

UPDATE public.profiles
SET role = 'admin', status = 'active', admin_roles = ARRAY['operations']
WHERE id = '10000000-0000-0000-0000-000000000002';

INSERT INTO public.documents (id, name, document_type, year, is_active)
VALUES
  ('20000000-0000-0000-0000-000000000001', 'Active RLS Contract', 'required', 2026, true),
  ('20000000-0000-0000-0000-000000000002', 'Inactive RLS Contract', 'required', 2026, false);

INSERT INTO public.contract_sections (id, document_id, title, body_html, sort_order)
VALUES
  (
    '30000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000001',
    'Active Terms',
    '<p>Members should be able to read this section.</p>',
    1
  ),
  (
    '30000000-0000-0000-0000-000000000002',
    '20000000-0000-0000-0000-000000000002',
    'Inactive Terms',
    '<p>Only admins should be able to read this section.</p>',
    1
  );

SELECT set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SET LOCAL ROLE authenticated;
CREATE TEMP TABLE member_visible_contract_sections ON COMMIT DROP AS
SELECT id, document_id, title, body_html
FROM public.contract_sections
WHERE document_id IN (
  '20000000-0000-0000-0000-000000000001',
  '20000000-0000-0000-0000-000000000002'
);
RESET ROLE;

SELECT set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000002', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SET LOCAL ROLE authenticated;
CREATE TEMP TABLE admin_visible_contract_sections ON COMMIT DROP AS
SELECT id, document_id, title
FROM public.contract_sections
WHERE document_id IN (
  '20000000-0000-0000-0000-000000000001',
  '20000000-0000-0000-0000-000000000002'
);
RESET ROLE;

SELECT is(
  (SELECT count(*)::int FROM member_visible_contract_sections),
  1,
  'authenticated members can read sections for active documents'
);

SELECT is(
  (
    SELECT count(*)::int
    FROM member_visible_contract_sections
    WHERE title = 'Active Terms'
      AND body_html = '<p>Members should be able to read this section.</p>'
  ),
  1,
  'authenticated members see the active document section body'
);

SELECT is(
  (
    SELECT count(*)::int
    FROM member_visible_contract_sections
    WHERE document_id = '20000000-0000-0000-0000-000000000002'
  ),
  0,
  'authenticated members cannot read sections for inactive documents'
);

SELECT is(
  (SELECT count(*)::int FROM admin_visible_contract_sections),
  2,
  'admins can read active and inactive document sections'
);

SELECT is(
  (
    SELECT count(*)::int
    FROM admin_visible_contract_sections
    WHERE document_id = '20000000-0000-0000-0000-000000000002'
  ),
  1,
  'contract_sections_admin_all still lets admins read inactive document sections'
);

SELECT * FROM finish();
ROLLBACK;
