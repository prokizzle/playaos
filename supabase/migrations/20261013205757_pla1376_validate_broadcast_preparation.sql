-- Validate separately after the initial column-addition lock has been released.
-- Existing values began NULL; NOT VALID already checks every new or updated row.
-- Supabase gives this file its own transaction. VALIDATE permits ordinary reads/writes.
SET lock_timeout = '2s';
SET statement_timeout = '30s';
ALTER TABLE public.email_broadcasts
  VALIDATE CONSTRAINT email_broadcasts_preparation_status_check,
  VALIDATE CONSTRAINT email_broadcasts_preparation_data_check;
