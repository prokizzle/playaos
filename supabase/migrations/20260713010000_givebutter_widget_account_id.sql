-- Store the public Givebutter widget account identifier per organization.
-- The API key does not expose this identifier through the documented API.
set lock_timeout = '1s';
set statement_timeout = '5s';

ALTER TABLE givebutter_integrations
  ADD COLUMN IF NOT EXISTS widget_account_id text;
