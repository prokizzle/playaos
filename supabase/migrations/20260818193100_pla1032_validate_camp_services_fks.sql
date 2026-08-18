-- PLA-1032 follow-up: validate the FKs added NOT VALID in 20260818193000.
--
-- Separate file on purpose (same reasoning as 20260812200001): Supabase
-- wraps each migration in one transaction, so VALIDATE in the same file as
-- ADD CONSTRAINT would hold the ACCESS EXCLUSIVE lock for the whole
-- transaction. New service_id columns are all NULL, so the scans are empty.

SET lock_timeout = '5s';
SET statement_timeout = '30s';

ALTER TABLE public.shift_types
  VALIDATE CONSTRAINT shift_types_org_id_service_id_fkey;

ALTER TABLE public.inventory_items
  VALIDATE CONSTRAINT inventory_items_org_id_service_id_fkey;

ALTER TABLE public.tasks
  VALIDATE CONSTRAINT tasks_org_id_service_id_fkey;
