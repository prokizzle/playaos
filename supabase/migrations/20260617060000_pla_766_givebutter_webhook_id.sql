SET lock_timeout = '2s';
SET statement_timeout = '20s';

-- PLA-766: store the Givebutter-provisioned webhook id so the integration can
-- reuse/update its webhook idempotently instead of creating duplicates. The
-- signing secret continues to live in webhook_secret (now sourced from the
-- Givebutter API "signature" field rather than manual entry).
ALTER TABLE givebutter_integrations ADD COLUMN IF NOT EXISTS webhook_id text;
