-- ADR-128 / playa-0i3qp.2.1: canonical operational event identity.
-- Expansion only: no legacy writes, backfill, active-year replacement or publication.
-- Browser writes remain revoked; participant policies arrive with participation.
SET lock_timeout = '2s';
SET statement_timeout = '30s';

CREATE FUNCTION public.is_valid_event_timezone(p_timezone text)
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM pg_catalog.pg_timezone_names t
    WHERE t.name = p_timezone
      AND t.name NOT LIKE 'posix/%'
      AND t.name NOT LIKE 'right/%'
  );
$$;
REVOKE ALL ON FUNCTION public.is_valid_event_timezone(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_valid_event_timezone(text) TO authenticated, service_role;

CREATE TABLE public.events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  org_id uuid NOT NULL,
  slug text NOT NULL,
  name text NOT NULL,
  description text,
  location text,
  status text DEFAULT 'draft' NOT NULL,
  start_date date,
  end_date date,
  timezone text,
  registration_mode text DEFAULT 'open' NOT NULL,
  registration_opens_at timestamptz,
  registration_closes_at timestamptz,
  capacity integer,
  preset text,
  feature_overrides jsonb DEFAULT '{}'::jsonb NOT NULL,
  reference_source text,
  reference_id text,
  source_event_id uuid,
  created_at timestamptz DEFAULT now() NOT NULL,
  updated_at timestamptz DEFAULT now() NOT NULL,
  published_at timestamptz,
  archived_at timestamptz,
  CONSTRAINT events_org_id_id_key UNIQUE (org_id, id),
  CONSTRAINT events_org_slug_key UNIQUE (org_id, slug),
  CONSTRAINT events_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id),
  CONSTRAINT events_source_event_same_org_fkey FOREIGN KEY (org_id, source_event_id) REFERENCES public.events(org_id, id),
  CONSTRAINT events_slug_check CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) <= 80),
  CONSTRAINT events_name_check CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  CONSTRAINT events_status_check CHECK (status IN ('draft', 'published', 'archived')),
  CONSTRAINT events_dates_check CHECK (start_date IS NULL OR end_date IS NULL OR start_date <= end_date),
  CONSTRAINT events_timezone_check CHECK (timezone IS NULL OR public.is_valid_event_timezone(timezone)),
  CONSTRAINT events_published_metadata_check CHECK (
    status <> 'published' OR (start_date IS NOT NULL AND end_date IS NOT NULL AND timezone IS NOT NULL)
  ),
  CONSTRAINT events_registration_mode_check CHECK (registration_mode IN ('open', 'approval', 'invite_only')),
  CONSTRAINT events_registration_window_check CHECK (
    registration_opens_at IS NULL OR registration_closes_at IS NULL OR registration_opens_at <= registration_closes_at
  ),
  CONSTRAINT events_capacity_check CHECK (capacity IS NULL OR capacity > 0),
  CONSTRAINT events_feature_overrides_check CHECK (
    jsonb_typeof(feature_overrides) = 'object'
    AND NOT jsonb_path_exists(feature_overrides, '$.* ? (@.type() != "boolean")')
  ),
  CONSTRAINT events_reference_check CHECK ((reference_source IS NULL) = (reference_id IS NULL)),
  CONSTRAINT events_source_not_self_check CHECK (source_event_id IS DISTINCT FROM id)
);
CREATE INDEX events_org_status_start_idx ON public.events (org_id, status, start_date);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON public.events
  FOR EACH ROW EXECUTE FUNCTION moddatetime('updated_at');

CREATE TABLE public.event_phases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  org_id uuid NOT NULL,
  event_id uuid NOT NULL,
  key text NOT NULL,
  label text NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  created_at timestamptz DEFAULT now() NOT NULL,
  updated_at timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT event_phases_org_event_id_key UNIQUE (org_id, event_id, id),
  CONSTRAINT event_phases_event_key_key UNIQUE (org_id, event_id, key),
  CONSTRAINT event_phases_event_same_org_fkey FOREIGN KEY (org_id, event_id) REFERENCES public.events(org_id, id),
  CONSTRAINT event_phases_key_check CHECK (key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(key) <= 80),
  CONSTRAINT event_phases_label_check CHECK (length(btrim(label)) BETWEEN 1 AND 120),
  CONSTRAINT event_phases_dates_check CHECK (start_date <= end_date)
);

CREATE TRIGGER handle_updated_at BEFORE UPDATE ON public.event_phases
  FOR EACH ROW EXECUTE FUNCTION moddatetime('updated_at');

ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_phases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.events, public.event_phases FROM anon, authenticated;
GRANT SELECT ON public.events, public.event_phases TO authenticated;
GRANT ALL ON public.events, public.event_phases TO service_role;

CREATE POLICY events_select_admin ON public.events
FOR SELECT TO authenticated USING (public.current_is_org_admin(org_id));
CREATE POLICY event_phases_select_admin ON public.event_phases
FOR SELECT TO authenticated USING (public.current_is_org_admin(org_id));

COMMENT ON TABLE public.events IS
  'Private organization-owned operational events (ADR-128), distinct from public bm_events. Legacy year consumers are not yet cut over.';
COMMENT ON TABLE public.event_phases IS
  'Explicit setup/main/teardown date ranges for a tenant-owned event; phases may extend its main dates.';
