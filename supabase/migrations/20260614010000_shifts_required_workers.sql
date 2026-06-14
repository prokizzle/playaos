SET lock_timeout = '2s';
SET statement_timeout = '20s';

ALTER TABLE shifts
  ADD COLUMN IF NOT EXISTS required_workers integer NOT NULL DEFAULT 1;

ALTER TABLE organizations
  ADD COLUMN IF NOT EXISTS min_member_shifts integer NOT NULL DEFAULT 0;
