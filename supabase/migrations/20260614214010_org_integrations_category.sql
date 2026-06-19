SET lock_timeout = '2s';
SET statement_timeout = '20s';

-- Add category column to org_integrations to distinguish transactional vs campaign email
ALTER TABLE org_integrations
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'transactional';
