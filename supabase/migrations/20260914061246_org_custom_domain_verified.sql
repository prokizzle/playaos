-- PLA-1221 / ADR-090: track DNS verification before custom domains enter the auth redirect allowlist.
set lock_timeout = '2s';
set statement_timeout = '30s';

ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS custom_domain_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS auth_custom_domain_verified_at timestamptz;

COMMENT ON COLUMN public.organizations.custom_domain_verified_at IS
  'Set when Vercel reports organizations.custom_domain DNS/SSL verified. Auth redirects must not trust the domain until this is non-null (ADR-090).';

COMMENT ON COLUMN public.organizations.auth_custom_domain_verified_at IS
  'Set when Vercel reports organizations.auth_custom_domain DNS/SSL verified. Auth redirects must not trust the domain until this is non-null (ADR-090).';
