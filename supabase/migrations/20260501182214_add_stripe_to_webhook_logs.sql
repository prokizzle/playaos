-- Allow Stripe events in webhook_logs and add idempotency dedup column.
--
-- Two changes, both additive and safe for existing 4 providers
-- (givebutter, calcom, resend, documenso):
--
-- 1. Extend the provider CHECK constraint to include 'stripe'. Existing
--    rows are unaffected; no rewrite. Drop+add because Postgres CHECK
--    constraints can't be ALTERed in place.
--
-- 2. Add provider_event_id (nullable) for Stripe's event.id-based
--    idempotency. Existing rows backfill as NULL. The unique index is
--    partial — only enforced where provider_event_id IS NOT NULL — so it
--    has no effect on legacy rows from other providers that don't supply
--    this field. Other providers can adopt the same dedup pattern later.

ALTER TABLE "public"."webhook_logs"
  DROP CONSTRAINT IF EXISTS "webhook_logs_provider_check";

ALTER TABLE "public"."webhook_logs"
  ADD CONSTRAINT "webhook_logs_provider_check"
  CHECK (provider = ANY (ARRAY['givebutter'::text, 'calcom'::text, 'resend'::text, 'documenso'::text, 'stripe'::text]));

ALTER TABLE "public"."webhook_logs"
  ADD COLUMN IF NOT EXISTS "provider_event_id" text;

CREATE UNIQUE INDEX IF NOT EXISTS "idx_webhook_logs_provider_event_id_unique"
  ON "public"."webhook_logs" (provider, provider_event_id)
  WHERE provider_event_id IS NOT NULL;
