SET lock_timeout = '2s';
SET statement_timeout = '20s';

ALTER TABLE organizations ADD COLUMN IF NOT EXISTS contact_email text;
