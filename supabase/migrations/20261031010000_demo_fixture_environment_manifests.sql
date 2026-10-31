-- Demo seeding is allowed only in an explicitly marked Supabase project.
-- These tables contain no customer data and are writable only by service_role.
SET lock_timeout = '5s';
SET statement_timeout = '30s';

CREATE TABLE public.demo_environment_markers (
  project_ref text PRIMARY KEY,
  environment_name text NOT NULL,
  enabled_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT demo_environment_markers_project_ref_check
    CHECK (project_ref ~ '^[a-z0-9-]{1,63}$')
);

CREATE TABLE public.demo_fixture_manifests (
  fixture_key text PRIMARY KEY,
  version text NOT NULL,
  project_ref text NOT NULL REFERENCES public.demo_environment_markers(project_ref),
  owned_ids jsonb NOT NULL,
  baseline jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT demo_fixture_manifests_fixture_key_check
    CHECK (fixture_key ~ '^[a-z0-9-]{1,80}$'),
  CONSTRAINT demo_fixture_manifests_owned_ids_check
    CHECK (jsonb_typeof(owned_ids) = 'object'),
  CONSTRAINT demo_fixture_manifests_baseline_check
    CHECK (jsonb_typeof(baseline) = 'object')
);

ALTER TABLE public.demo_environment_markers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.demo_fixture_manifests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.demo_environment_markers, public.demo_fixture_manifests FROM anon, authenticated;
GRANT ALL ON public.demo_environment_markers, public.demo_fixture_manifests TO service_role;

COMMENT ON TABLE public.demo_environment_markers IS
  'Explicit allowlist of Supabase projects where synthetic demo fixtures may be seeded.';
COMMENT ON TABLE public.demo_fixture_manifests IS
  'Exact ownership manifest for deterministic synthetic demo data and safe repair/reset.';
