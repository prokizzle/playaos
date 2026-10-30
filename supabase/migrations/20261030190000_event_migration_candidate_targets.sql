-- ADR-128 / playa-0i3qp.10.1: unresolved lifecycle evidence may still identify a candidate event.
-- Keep candidate event IDs tenant-scoped and make them available to backfill reconciliation.
SET lock_timeout = '2s';
SET statement_timeout = '10min';

ALTER TABLE public.event_migration_mappings
  DROP CONSTRAINT event_migration_mappings_target_check,
  ADD CONSTRAINT event_migration_mappings_target_check CHECK (
    (status = 'excluded' AND target_event_id IS NULL AND target_participation_event_id IS NULL AND target_participation_id IS NULL)
    OR (status = 'unresolved' AND target_table = 'events' AND target_event_id IS NOT NULL AND target_participation_event_id IS NULL AND target_participation_id IS NULL)
    OR (status = 'unresolved' AND target_event_id IS NULL AND target_participation_event_id IS NULL AND target_participation_id IS NULL)
    OR (status = 'mapped' AND (
      (target_table = 'events' AND target_event_id IS NOT NULL AND target_participation_event_id IS NULL AND target_participation_id IS NULL)
      OR (target_table = 'event_participations' AND target_event_id IS NULL AND target_participation_event_id IS NOT NULL AND target_participation_id IS NOT NULL)
    ))
  ) NOT VALID;
