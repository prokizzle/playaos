-- PLA-1021 follow-up: validate the FKs added NOT VALID in 20260812200000.
--
-- Separate migration on purpose, same reasoning as 20260801000001: Supabase
-- runs each migration inside a transaction, so validating in the same file
-- as the ADD CONSTRAINT would hold both locks for the whole transaction.
-- VALIDATE takes SHARE UPDATE EXCLUSIVE, which readers and writers can work
-- alongside. Both scans are expected to be trivial — the prior migration's
-- audit query found zero existing violations for either pair.

SET lock_timeout = '5s';
SET statement_timeout = '30s';

ALTER TABLE public.member_tag_assignments
  VALIDATE CONSTRAINT member_tag_assignments_org_id_tag_id_fkey;

ALTER TABLE public.member_group_members
  VALIDATE CONSTRAINT member_group_members_org_id_group_id_fkey;
