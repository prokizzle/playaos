-- Backfill Crowded.org integration columns on profiles to match Drizzle.
--
-- Drizzle has declared profiles.crowdedContactId + profiles.crowdedSyncPending
-- since the Crowded integration ports landed (packages/db/src/schema/schema.ts
-- lines 3852-3853). No migration was ever written for these — surfaced when
-- createOrg tried to insert a profile and got SQLSTATE 42703 on prod:
-- `column "crowded_contact_id" of relation "profiles" does not exist`.
--
-- IF NOT EXISTS makes this idempotent for local/preview branches where the
-- columns may already exist via a Drizzle-driven setup.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS crowded_contact_id text;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS crowded_sync_pending boolean DEFAULT false;

COMMENT ON COLUMN public.profiles.crowded_contact_id IS 'Crowded.org contact ID for this profile (one-to-one mapping with the upstream Crowded record).';
COMMENT ON COLUMN public.profiles.crowded_sync_pending IS 'True when a Crowded sync is queued for this profile; cleared by the sync worker after success.';
