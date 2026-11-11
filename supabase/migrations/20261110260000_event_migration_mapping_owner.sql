-- playa-0i3qp.11.5.6: event_migration_mappings.owner records which writer owns a mapping row.
--
-- Live on merge: adds event_migration_mappings.owner.
--
-- The camp-year lifecycle (portal-data settings/camp-year-lifecycle.ts) writes a camp year's
-- event mapping on every transition and lessons save. A rerun of the canonical-event backfill
-- then re-derived that year's event and mapping from camp_years and could undo lifecycle state:
-- re-draft an archived event, clear a blocker, or replace a preserved fingerprint. With owner,
-- the lifecycle stamps its rows 'lifecycle' and the backfill never writes an owned year's event,
-- provenance or mapping (ADR-132 amendment).
--
-- Additive. Existing rows and any insert that omits the column get 'backfill', so app code
-- deployed before this change keeps working. No backfill of data, no policy or grant change.

SET lock_timeout = '2s';
SET statement_timeout = '30s';

ALTER TABLE public.event_migration_mappings
  ADD COLUMN owner text NOT NULL DEFAULT 'backfill'
  CONSTRAINT event_migration_mappings_owner_check CHECK (owner IN ('backfill', 'lifecycle'));

COMMENT ON COLUMN public.event_migration_mappings.owner IS
  'Which writer owns the row: backfill (the canonical-event backfill) or lifecycle (the camp-year lifecycle). Present on every mapping row, but only the camp-year paths read it: the backfill skips a camp_years mapping the lifecycle owns (playa-0i3qp.11.5.6, ADR-132).';
