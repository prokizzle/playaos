-- ADR-128 / playa-0i3qp.10.1: validate candidate target references separately from constraint creation.
SET lock_timeout = '2s';
SET statement_timeout = '10min';

ALTER TABLE public.event_migration_mappings
  VALIDATE CONSTRAINT event_migration_mappings_target_check;
