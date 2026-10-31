SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '5min';

ALTER TABLE public.event_requirements
  ADD COLUMN first_timer_only boolean NOT NULL DEFAULT false;

ALTER TABLE public.event_migration_mappings
  ADD COLUMN source_snapshot jsonb;

COMMENT ON COLUMN public.event_requirements.first_timer_only IS
  'Preserves the legacy checklist audience restriction in each event-owned requirement snapshot.';
COMMENT ON COLUMN public.event_migration_mappings.source_snapshot IS
  'Checklist timestamp provenance only; excludes profile and member fields.';

