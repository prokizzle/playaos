-- PLA-939 (Scholarships Slice 1): correlate a local discount_codes row to its Givebutter-side
-- discount code + campaign, so Slice 2 can create/update/delete the code via the Givebutter API.
-- Both columns are nullable; pre-existing rows (local-only codes) carry no Givebutter linkage and
-- are simply un-synced until Slice 2 backfills or a new code is created. No behavior change here.
set lock_timeout = '2s';
set statement_timeout = '30s';

alter table discount_codes
  add column if not exists givebutter_discount_code_id text,
  add column if not exists givebutter_campaign_id text;
