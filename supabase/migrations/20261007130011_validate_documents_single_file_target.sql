-- Validate documents_single_file_target (added NOT VALID by 20261007130001) in its own
-- migration, so its own transaction. VALIDATE CONSTRAINT takes only SHARE UPDATE EXCLUSIVE,
-- so reads and writes on documents continue during the scan.
SET lock_timeout = '2s';
SET statement_timeout = '60s';

ALTER TABLE public.documents VALIDATE CONSTRAINT documents_single_file_target;
